import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import * as collectionModels from "@/app/api/v1/collections/[id]/models/route";
import * as oneCollection from "@/app/api/v1/collections/[id]/route";
import * as collections from "@/app/api/v1/collections/route";
import { model } from "@/server/db/schema";
import { createModel } from "@/server/services/models";
import type { Actor } from "@/server/services/types";
import {
  bindAuthToTestDb,
  createTestApiKey,
  createTestUser,
} from "./helpers/auth";
import { setupTestDb } from "./helpers/db";
import { call } from "./helpers/http";

const ctx = setupTestDb();
bindAuthToTestDb(ctx);

let ownerActor: Actor;
let ownerRw: string;
let ownerRead: string;
let otherRw: string;

beforeAll(async () => {
  const owner = await createTestUser(ctx.db);
  const other = await createTestUser(ctx.db);
  ownerActor = {
    userId: owner.id,
    role: "user",
    apiKeyId: null,
    permission: "read+write",
    channel: "web",
  };
  ownerRw = (await createTestApiKey(owner.id, "read+write")).key;
  ownerRead = (await createTestApiKey(owner.id, "read")).key;
  otherRw = (await createTestApiKey(other.id, "read+write")).key;
});

async function readyModel(title: string) {
  const created = await createModel(ctx.db, ownerActor, { title });
  await ctx.db
    .update(model)
    .set({ status: "ready" })
    .where(eq(model.id, created.id));
  return created;
}

async function newCollection(
  body: Record<string, unknown> = {},
  name = "A collection",
) {
  const res = await call(
    collections.POST,
    "/api/v1/collections",
    {},
    { method: "POST", body: { name, ...body }, key: ownerRw },
  );
  expect(res.status).toBe(201);
  return res.body as { id: string; visibility: string };
}

describe("collection routes", () => {
  it("creates, reads, edits, lists, and deletes a collection as the owner", async () => {
    const created = await newCollection({}, "Garden");
    expect(created.visibility).toBe("private");
    const path = `/api/v1/collections/${created.id}`;
    const params = { id: created.id };

    const got = await call(oneCollection.GET, path, params, { key: ownerRead });
    expect(got.status).toBe(200);
    expect(got.body.name).toBe("Garden");

    const edited = await call(oneCollection.PATCH, path, params, {
      method: "PATCH",
      body: { description: "Plants", visibility: "unlisted" },
      key: ownerRw,
    });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({
      description: "Plants",
      visibility: "unlisted",
    });

    const listed = await call(
      collections.GET,
      "/api/v1/collections",
      {},
      {
        key: ownerRead,
      },
    );
    expect(listed.status).toBe(200);
    expect(listed.body.items.map((c: { id: string }) => c.id)).toContain(
      created.id,
    );

    const deleted = await call(oneCollection.DELETE, path, params, {
      method: "DELETE",
      key: ownerRw,
    });
    expect(deleted.status).toBe(204);
    const gone = await call(oneCollection.GET, path, params, {
      key: ownerRead,
    });
    expect(gone.status).toBe(404);
  });

  it("answers 404 for a private collection to another user and a visitor", async () => {
    const created = await newCollection();
    const params = { id: created.id };
    const path = `/api/v1/collections/${created.id}`;
    expect((await call(oneCollection.GET, path, params)).status).toBe(404);
    expect(
      (await call(oneCollection.GET, path, params, { key: otherRw })).status,
    ).toBe(404);
  });

  it("shows an unlisted collection by link and keeps it out of the list of another user", async () => {
    const created = await newCollection({ visibility: "unlisted" });
    const res = await call(
      oneCollection.GET,
      `/api/v1/collections/${created.id}`,
      { id: created.id },
    );
    expect(res.status).toBe(200);
    const others = await call(
      collections.GET,
      "/api/v1/collections",
      {},
      {
        key: otherRw,
      },
    );
    expect(others.body.items.map((c: { id: string }) => c.id)).not.toContain(
      created.id,
    );
  });

  it("requires a key to list", async () => {
    const res = await call(collections.GET, "/api/v1/collections", {});
    expect(res.status).toBe(401);
  });

  it("rejects a write without a key and with a read key", async () => {
    const created = await newCollection();
    const params = { id: created.id };
    expect(
      (
        await call(
          collections.POST,
          "/x",
          {},
          { method: "POST", body: { name: "Nope" } },
        )
      ).status,
    ).toBe(401);
    const denied = await call(
      collections.POST,
      "/x",
      {},
      { method: "POST", body: { name: "Nope" }, key: ownerRead },
    );
    expect(denied.status).toBe(403);
    for (const [handler, method] of [
      [oneCollection.PATCH, "PATCH"],
      [oneCollection.DELETE, "DELETE"],
      [collectionModels.POST, "POST"],
      [collectionModels.DELETE, "DELETE"],
    ] as const) {
      const res = await call(handler, "/x", params, {
        method,
        body:
          method === "DELETE" && handler === oneCollection.DELETE
            ? undefined
            : { name: "x", models: ["a"] },
        key: ownerRead,
      });
      expect(res.status, method).toBe(403);
    }
  });

  it("returns forbidden to another user on a public collection write", async () => {
    const created = await newCollection({ visibility: "public" });
    const params = { id: created.id };
    const patch = await call(oneCollection.PATCH, "/x", params, {
      method: "PATCH",
      body: { name: "Taken" },
      key: otherRw,
    });
    expect(patch.status).toBe(403);
    expect(
      (
        await call(oneCollection.DELETE, "/x", params, {
          method: "DELETE",
          key: otherRw,
        })
      ).status,
    ).toBe(403);
    for (const [handler, method] of [
      [collectionModels.POST, "POST"],
      [collectionModels.DELETE, "DELETE"],
    ] as const) {
      const res = await call(handler, "/x", params, {
        method,
        body: { models: ["a"] },
        key: otherRw,
      });
      expect(res.status, method).toBe(403);
    }
  });

  it("adds a model twice and removes it", async () => {
    const m = await readyModel("Route model");
    const created = await newCollection({ visibility: "public" });
    const params = { id: created.id };
    const path = `/api/v1/collections/${created.id}/models`;
    for (let i = 0; i < 2; i++) {
      const added = await call(collectionModels.POST, path, params, {
        method: "POST",
        body: { models: [m.id] },
        key: ownerRw,
      });
      expect(added.status).toBe(200);
      expect(added.body.members.map((x: { id: string }) => x.id)).toEqual([
        m.id,
      ]);
    }
    const removed = await call(collectionModels.DELETE, path, params, {
      method: "DELETE",
      body: { models: [m.id] },
      key: ownerRw,
    });
    expect(removed.status).toBe(200);
    expect(removed.body.members).toEqual([]);
  });

  it("rejects an invalid body as invalid_input", async () => {
    const res = await call(
      collections.POST,
      "/x",
      {},
      { method: "POST", body: { name: "" }, key: ownerRw },
    );
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
  });
});
