import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { downloadEvent, model, modelFile } from "@/server/db/schema";
import { createModel } from "@/server/services/models";
import type { Actor } from "@/server/services/types";
import {
  bindAuthToTestDb,
  createTestApiKey,
  createTestUser,
} from "./helpers/auth";
import { setupTestDb } from "./helpers/db";
import { call } from "./helpers/http";
import { createTestStorage, putToUrl } from "./helpers/storage";

const enqueue = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/server/queue/boss", () => ({ enqueue }));

import * as download from "@/app/api/v1/models/[id]/download/route";
import * as complete from "@/app/api/v1/models/[id]/files/[fileId]/complete/route";
import * as files from "@/app/api/v1/models/[id]/files/route";
import * as related from "@/app/api/v1/models/[id]/related/route";
import * as reports from "@/app/api/v1/models/[id]/reports/route";
import * as one from "@/app/api/v1/models/[id]/route";
import * as models from "@/app/api/v1/models/route";
import * as search from "@/app/api/v1/models/search/route";

const ctx = setupTestDb();
bindAuthToTestDb(ctx);
const storage = createTestStorage();
const GLB = Buffer.from("glb-bytes-0123456789");

let owner: { id: string };
let ownerRw: string;
let ownerRead: string;
let otherRw: string;
let readyId: string;

function actorOf(userId: string): Actor {
  return {
    userId,
    role: "user",
    apiKeyId: null,
    permission: "read+write",
    channel: "rest",
  };
}

async function makeModel(
  title: string,
  extra: Partial<typeof model.$inferInsert> = {},
) {
  const created = await createModel(ctx.db, actorOf(owner.id), { title });
  await ctx.db
    .update(model)
    .set({ status: "ready", ...extra })
    .where(eq(model.id, created.id));
  return created;
}

beforeAll(async () => {
  owner = await createTestUser(ctx.db, { name: "Owner" });
  const other = await createTestUser(ctx.db);
  ownerRw = (await createTestApiKey(owner.id, "read+write")).key;
  ownerRead = (await createTestApiKey(owner.id, "read")).key;
  otherRw = (await createTestApiKey(other.id, "read+write")).key;

  const ready = await makeModel("Cute Reindeer with Red Scarf");
  readyId = ready.id;
  const glbKey = `models/${ready.id}/glb.glb`;
  await storage.put(glbKey, GLB, "model/gltf-binary");
  await ctx.db.insert(modelFile).values({
    modelId: ready.id,
    kind: "glb",
    storageKey: glbKey,
    sizeBytes: GLB.length,
    sha256: "abc123",
    status: "ready",
  });
  await makeModel("Draft Model", { status: "draft" });
  await makeModel("Unlisted Model", { visibility: "unlisted" });
});

describe("GET /models", () => {
  it("returns public ready models without a key", async () => {
    const res = await call(models.GET, "/api/v1/models", {});
    expect(res.status).toBe(200);
    expect(res.body.items.map((m: { title: string }) => m.title)).toEqual([
      "Cute Reindeer with Red Scarf",
    ]);
    expect(res.body).toHaveProperty("nextCursor");
  });

  it("returns invalid_input for a bad query", async () => {
    const res = await call(models.GET, "/api/v1/models?limit=999", {});
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
  });
});

describe("POST /models", () => {
  const input = { title: "Created By Rest" };

  it("returns 401 without a key", async () => {
    const res = await call(
      models.POST,
      "/api/v1/models",
      {},
      { method: "POST", body: input },
    );
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("unauthorized");
  });

  it("returns 403 with a read key", async () => {
    const res = await call(
      models.POST,
      "/api/v1/models",
      {},
      { method: "POST", body: input, key: ownerRead },
    );
    expect(res.status).toBe(403);
  });

  it("returns 201 with a read+write key", async () => {
    const res = await call(
      models.POST,
      "/api/v1/models",
      {},
      { method: "POST", body: input, key: ownerRw },
    );
    expect(res.status).toBe(201);
    expect(res.body.title).toBe("Created By Rest");
    expect(res.body.status).toBe("draft");
  });

  it("returns invalid_input for a missing title", async () => {
    const res = await call(
      models.POST,
      "/api/v1/models",
      {},
      { method: "POST", body: {}, key: ownerRw },
    );
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
  });

  it("ignores a key in the query string", async () => {
    const res = await call(
      models.POST,
      `/api/v1/models?api_key=${ownerRw}`,
      {},
      { method: "POST", body: input },
    );
    expect(res.status).toBe(401);
  });
});

describe("GET, PATCH, DELETE /models/{id}", () => {
  it("returns details to anyone for a ready model", async () => {
    const res = await call(one.GET, "/x", { id: readyId });
    expect(res.status).toBe(200);
    expect(res.body.title).toBe("Cute Reindeer with Red Scarf");
    expect(res.body.files[0].kind).toBe("glb");
  });

  it("returns 404 for a draft model to a non-owner", async () => {
    const draft = await createModel(ctx.db, actorOf(owner.id), {
      title: "Hidden Draft",
    });
    expect((await call(one.GET, "/x", { id: draft.id })).status).toBe(404);
    expect(
      (await call(one.GET, "/x", { id: draft.id }, { key: ownerRw })).status,
    ).toBe(200);
  });

  it("lets the owner edit, and refuses another user", async () => {
    const mine = await createModel(ctx.db, actorOf(owner.id), {
      title: "Before",
    });
    const patch = { method: "PATCH", body: { title: "After" } };
    const denied = await call(
      one.PATCH,
      "/x",
      { id: mine.id },
      { ...patch, key: otherRw },
    );
    expect(denied.status).toBe(403);
    const ok = await call(
      one.PATCH,
      "/x",
      { id: mine.id },
      { ...patch, key: ownerRw },
    );
    expect(ok.status).toBe(200);
    expect(ok.body.title).toBe("After");
    expect((await call(one.PATCH, "/x", { id: mine.id }, patch)).status).toBe(
      401,
    );
    expect(
      (
        await call(
          one.PATCH,
          "/x",
          { id: mine.id },
          { method: "PATCH", body: {}, key: ownerRw },
        )
      ).status,
    ).toBe(400);
  });

  it("deletes with 204 and then returns 404", async () => {
    const mine = await createModel(ctx.db, actorOf(owner.id), {
      title: "To Delete",
    });
    expect(
      (await call(one.DELETE, "/x", { id: mine.id }, { method: "DELETE" }))
        .status,
    ).toBe(401);
    const res = await call(
      one.DELETE,
      "/x",
      { id: mine.id },
      { method: "DELETE", key: ownerRw },
    );
    expect(res.status).toBe(204);
    // A deleted model is gone for anyone but the owner and admins.
    expect((await call(one.GET, "/x", { id: mine.id })).status).toBe(404);
    const owned = await call(one.GET, "/x", { id: mine.id }, { key: ownerRw });
    expect(owned.body.deletedAt).not.toBeNull();
  });
});

describe("upload flow", () => {
  it("creates an upload, accepts the PUT, and completes it", async () => {
    const mine = await createModel(ctx.db, actorOf(owner.id), {
      title: "Upload Flow",
    });
    const input = {
      kind: "glb",
      filename: "m.glb",
      sizeBytes: GLB.length,
      contentType: "model/gltf-binary",
    };
    expect(
      (
        await call(
          files.POST,
          "/x",
          { id: mine.id },
          { method: "POST", body: input },
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await call(
          files.POST,
          "/x",
          { id: mine.id },
          { method: "POST", body: input, key: ownerRead },
        )
      ).status,
    ).toBe(403);

    const created = await call(
      files.POST,
      "/x",
      { id: mine.id },
      { method: "POST", body: input, key: ownerRw },
    );
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ target: "file", method: "PUT" });
    expect(typeof created.body.uploadId).toBe("string");
    expect(typeof created.body.uploadUrl).toBe("string");

    const put = await putToUrl(
      created.body.uploadUrl,
      GLB,
      created.body.headers,
    );
    expect(put.ok).toBe(true);

    const params = { id: mine.id, fileId: created.body.uploadId };
    expect(
      (await call(complete.POST, "/x", params, { method: "POST" })).status,
    ).toBe(401);
    const done = await call(complete.POST, "/x", params, {
      method: "POST",
      key: ownerRw,
    });
    expect(done.status).toBe(200);
    expect(done.body).toEqual({ status: "processing" });
    expect(enqueue).toHaveBeenCalledWith(
      "validate-upload",
      expect.objectContaining({
        modelId: mine.id,
        uploadId: created.body.uploadId,
      }),
      expect.anything(),
    );
  });
});

describe("GET /models/{id}/download", () => {
  it("requires a key", async () => {
    const res = await call(download.GET, "/x?format=glb", { id: readyId });
    expect(res.status).toBe(401);
  });

  it("ignores a key in the query string", async () => {
    const res = await call(download.GET, `/x?format=glb&api_key=${ownerRw}`, {
      id: readyId,
    });
    expect(res.status).toBe(401);
  });

  it("returns a url and records a rest download_event", async () => {
    const res = await call(
      download.GET,
      "/x?format=glb",
      { id: readyId },
      { key: ownerRead },
    );
    expect(res.status).toBe(200);
    expect(res.body.url).toMatch(/^http/);
    const events = await ctx.db
      .select()
      .from(downloadEvent)
      .where(eq(downloadEvent.modelId, readyId));
    expect(events).toHaveLength(1);
    expect(events[0].channel).toBe("rest");
    expect(events[0].apiKeyId).not.toBeNull();
  });

  it("returns invalid_input for an unknown format and 404 for a missing file", async () => {
    expect(
      (
        await call(
          download.GET,
          "/x?format=exe",
          { id: readyId },
          { key: ownerRead },
        )
      ).status,
    ).toBe(400);
    expect(
      (await call(download.GET, "/x", { id: readyId }, { key: ownerRead }))
        .status,
    ).toBe(400);
    const res = await call(
      download.GET,
      "/x?format=fbx",
      { id: readyId },
      { key: ownerRead },
    );
    expect(res.status).toBe(404);
  });
});

describe("GET /models/search", () => {
  it("returns mode and items without a key", async () => {
    const res = await call(
      search.GET,
      "/x?q=reindeer",
      {},
      { headers: { "x-forwarded-for": "10.0.0.1" } },
    );
    expect(res.status).toBe(200);
    expect(res.body.mode).toBe("lexical");
    expect(res.body.items.map((m: { title: string }) => m.title)).toContain(
      "Cute Reindeer with Red Scarf",
    );
  });

  it("rate limits anonymous search per hashed IP but not a keyed caller", async () => {
    const headers = { "x-forwarded-for": "10.0.0.2" };
    for (let i = 0; i < 30; i++) {
      expect(
        (await call(search.GET, "/x?q=reindeer", {}, { headers })).status,
      ).toBe(200);
    }
    const limited = await call(search.GET, "/x?q=reindeer", {}, { headers });
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe("rate_limited");
    const keyed = await call(
      search.GET,
      "/x?q=reindeer",
      {},
      { headers, key: ownerRead },
    );
    expect(keyed.status).toBe(200);
  });

  it("returns invalid_input without q", async () => {
    const res = await call(
      search.GET,
      "/x",
      {},
      { headers: { "x-forwarded-for": "10.0.0.3" } },
    );
    expect(res.status).toBe(400);
  });
});

describe("GET /models/{id}/related and POST /models/{id}/reports", () => {
  it("returns related items", async () => {
    const res = await call(related.GET, "/x?limit=5", { id: readyId });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.items)).toBe(true);
    expect(
      (
        await call(related.GET, "/x", {
          id: "00000000-0000-4000-8000-000000000000",
        })
      ).status,
    ).toBe(404);
  });

  it("creates a report with a write key and validates the reason", async () => {
    const body = { reason: "spam", details: "ad" };
    expect(
      (
        await call(
          reports.POST,
          "/x",
          { id: readyId },
          { method: "POST", body },
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await call(
          reports.POST,
          "/x",
          { id: readyId },
          { method: "POST", body, key: ownerRead },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await call(
          reports.POST,
          "/x",
          { id: readyId },
          { method: "POST", body, key: otherRw },
        )
      ).status,
    ).toBe(201);
    const bad = await call(
      reports.POST,
      "/x",
      { id: readyId },
      { method: "POST", body: { reason: "nope" }, key: otherRw },
    );
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("invalid_input");
  });
});

describe("route files", () => {
  it("hold no SQL", () => {
    const dir = new URL("../../src/app/api/v1/models/", import.meta.url);
    const sources = [
      "route.ts",
      "search/route.ts",
      "[id]/route.ts",
      "[id]/files/route.ts",
      "[id]/files/[fileId]/complete/route.ts",
      "[id]/download/route.ts",
      "[id]/related/route.ts",
      "[id]/reports/route.ts",
    ].map((p) => readFileSync(new URL(p, dir), "utf8"));
    for (const source of sources) {
      expect(source).not.toMatch(
        /drizzle-orm|@\/server\/db\/schema|\.select\(|\.insert\(|\bsql`/,
      );
    }
  });
});
