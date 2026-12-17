import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as categories from "@/app/api/v1/categories/route";
import * as collectionSearch from "@/app/api/v1/collections/search/route";
import * as kitSearch from "@/app/api/v1/kits/search/route";
import * as modelSearch from "@/app/api/v1/models/search/route";
import * as openapi from "@/app/api/v1/openapi.json/route";
import * as cancel from "@/app/api/v1/requests/[id]/cancel/route";
import * as claim from "@/app/api/v1/requests/[id]/claim/route";
import * as fulfill from "@/app/api/v1/requests/[id]/fulfill/route";
import * as oneRequest from "@/app/api/v1/requests/[id]/route";
import * as requests from "@/app/api/v1/requests/route";
import * as tags from "@/app/api/v1/tags/route";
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

const enqueue = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/server/queue/boss", () => ({ enqueue }));

const ctx = setupTestDb();
bindAuthToTestDb(ctx);

let requesterId: string;
let requesterRw: string;
let requesterRead: string;
let workerId: string;
let workerRw: string;

function actorOf(userId: string): Actor {
  return {
    userId,
    role: "user",
    apiKeyId: null,
    permission: "read+write",
    channel: "rest",
  };
}

beforeAll(async () => {
  const requester = await createTestUser(ctx.db);
  const worker = await createTestUser(ctx.db);
  requesterId = requester.id;
  workerId = worker.id;
  requesterRw = (await createTestApiKey(requester.id, "read+write")).key;
  requesterRead = (await createTestApiKey(requester.id, "read")).key;
  workerRw = (await createTestApiKey(worker.id, "read+write")).key;
});

async function newRequest(title = "A request") {
  const res = await call(
    requests.POST,
    "/x",
    {},
    { method: "POST", body: { title, prompt: "a prompt" }, key: requesterRw },
  );
  expect(res.status).toBe(201);
  return res.body as { id: string };
}

describe("categories and tags", () => {
  it("creates a category with a write key and lists it without a key", async () => {
    const body = { name: "Space Ships" };
    expect(
      (await call(categories.POST, "/x", {}, { method: "POST", body })).status,
    ).toBe(401);
    expect(
      (
        await call(
          categories.POST,
          "/x",
          {},
          { method: "POST", body, key: requesterRead },
        )
      ).status,
    ).toBe(403);
    const created = await call(
      categories.POST,
      "/x",
      {},
      { method: "POST", body, key: requesterRw },
    );
    expect(created.status).toBe(200);
    expect(created.body.slug).toBe("space-ships");
    const again = await call(
      categories.POST,
      "/x",
      {},
      { method: "POST", body: { name: "space ships" }, key: requesterRw },
    );
    expect(again.body.id).toBe(created.body.id);
    expect(
      (
        await call(
          categories.POST,
          "/x",
          {},
          { method: "POST", body: {}, key: requesterRw },
        )
      ).status,
    ).toBe(400);

    const list = await call(categories.GET, "/x", {});
    expect(list.status).toBe(200);
    expect(list.body.items.map((c: { slug: string }) => c.slug)).toContain(
      "space-ships",
    );
  });

  it("lists tags without a key", async () => {
    const made = await createModel(ctx.db, actorOf(requesterId), {
      title: "Tagged",
      tags: ["Festive"],
    });
    await ctx.db
      .update(model)
      .set({ status: "ready" })
      .where(eq(model.id, made.id));
    const res = await call(tags.GET, "/x", {});
    expect(res.status).toBe(200);
    expect(res.body.items.map((t: { slug: string }) => t.slug)).toContain(
      "festive",
    );
    expect((await call(tags.GET, "/x?limit=0", {})).status).toBe(400);
  });
});

describe("requests", () => {
  it("creates a request: 401 without a key, 403 with a read key, 201 with a write key", async () => {
    const body = { title: "Dragon", prompt: "A dragon", category: "Animal" };
    expect(
      (await call(requests.POST, "/x", {}, { method: "POST", body })).status,
    ).toBe(401);
    expect(
      (
        await call(
          requests.POST,
          "/x",
          {},
          { method: "POST", body, key: requesterRead },
        )
      ).status,
    ).toBe(403);
    const ok = await call(
      requests.POST,
      "/x",
      {},
      { method: "POST", body, key: requesterRw },
    );
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ title: "Dragon", status: "open" });
    expect(ok.body).not.toHaveProperty("apiKeyId");
    expect(
      (
        await call(
          requests.POST,
          "/x",
          {},
          { method: "POST", body: { title: "" }, key: requesterRw },
        )
      ).status,
    ).toBe(400);
  });

  it("lists requests without a key, filters by status, and needs a key for mine", async () => {
    const made = await newRequest("Listed request");
    const list = await call(requests.GET, "/x?status=open", {});
    expect(list.status).toBe(200);
    expect(list.body.items.map((r: { id: string }) => r.id)).toContain(made.id);
    expect(list.body.items[0]).not.toHaveProperty("apiKeyId");
    const none = await call(requests.GET, "/x?status=fulfilled", {});
    expect(none.body.items).toEqual([]);
    expect((await call(requests.GET, "/x?mine=true", {})).status).toBe(401);
    const mine = await call(
      requests.GET,
      "/x?mine=true",
      {},
      { key: workerRw },
    );
    expect(mine.body.items).toEqual([]);
    expect((await call(requests.GET, "/x?status=bogus", {})).status).toBe(400);
  });

  it("returns one request and 404 for an unknown id", async () => {
    const made = await newRequest("Single");
    const res = await call(oneRequest.GET, "/x", { id: made.id });
    expect(res.status).toBe(200);
    expect(res.body.title).toBe("Single");
    expect(
      (await call(oneRequest.GET, "/x", { id: "not-a-uuid" })).status,
    ).toBe(404);
  });

  it("claims once, then fulfills with the claimer, and refuses a stranger", async () => {
    const made = await newRequest("Claim me");
    const params = { id: made.id };
    expect(
      (await call(claim.POST, "/x", params, { method: "POST" })).status,
    ).toBe(401);
    const claimed = await call(claim.POST, "/x", params, {
      method: "POST",
      key: workerRw,
    });
    expect(claimed.status).toBe(200);
    expect(claimed.body).toMatchObject({
      status: "claimed",
      claimedBy: workerId,
    });
    const second = await call(claim.POST, "/x", params, {
      method: "POST",
      key: requesterRw,
    });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("conflict");

    const delivered = await createModel(ctx.db, actorOf(workerId), {
      title: "Delivered",
    });
    const body = { model: delivered.id };
    const stranger = await call(fulfill.POST, "/x", params, {
      method: "POST",
      body,
      key: requesterRw,
    });
    expect(stranger.status).toBe(403);
    expect(
      (
        await call(fulfill.POST, "/x", params, {
          method: "POST",
          body: {},
          key: workerRw,
        })
      ).status,
    ).toBe(400);
    const done = await call(fulfill.POST, "/x", params, {
      method: "POST",
      body,
      key: workerRw,
    });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({
      status: "fulfilled",
      fulfilledModelId: delivered.id,
    });
  });

  it("cancels for the requester only, and only once", async () => {
    const made = await newRequest("Cancel me");
    const params = { id: made.id };
    expect(
      (await call(cancel.POST, "/x", params, { method: "POST" })).status,
    ).toBe(401);
    expect(
      (await call(cancel.POST, "/x", params, { method: "POST", key: workerRw }))
        .status,
    ).toBe(403);
    const ok = await call(cancel.POST, "/x", params, {
      method: "POST",
      key: requesterRw,
    });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe("cancelled");
    expect(
      (
        await call(cancel.POST, "/x", params, {
          method: "POST",
          key: requesterRw,
        })
      ).status,
    ).toBe(409);
  });
});

describe("GET /openapi.json", () => {
  const EXPECTED: [string, string][] = [
    ["/models", "get"],
    ["/models", "post"],
    ["/models/search", "get"],
    ["/models/{id}", "get"],
    ["/models/{id}", "patch"],
    ["/models/{id}", "delete"],
    ["/models/{id}/files", "post"],
    ["/models/{id}/files/{fileId}/complete", "post"],
    ["/me/models", "get"],
    ["/models/{id}/files/{fileId}", "get"],
    ["/models/{id}/files/{fileId}", "delete"],
    ["/models/{id}/media/{mediaId}", "delete"],
    ["/models/{id}/thumbnail", "put"],
    ["/models/{id}/download", "get"],
    ["/models/{id}/related", "get"],
    ["/models/{id}/reports", "post"],
    ["/categories", "get"],
    ["/categories", "post"],
    ["/tags", "get"],
    ["/requests", "get"],
    ["/requests", "post"],
    ["/requests/{id}", "get"],
    ["/requests/{id}", "patch"],
    ["/requests/{id}/images", "post"],
    ["/requests/{id}/images/{imageId}/complete", "post"],
    ["/requests/{id}/claim", "post"],
    ["/requests/{id}/fulfill", "post"],
    ["/requests/{id}/cancel", "post"],
    ["/kits", "get"],
    ["/kits/search", "get"],
    ["/kits", "post"],
    ["/kits/{id}", "get"],
    ["/kits/{id}", "patch"],
    ["/kits/{id}", "delete"],
    ["/kits/{id}/models", "post"],
    ["/kits/{id}/models", "delete"],
    ["/kits/{id}/models", "put"],
    ["/kits/{id}/download", "get"],
    ["/collections", "get"],
    ["/collections/search", "get"],
    ["/collections", "post"],
    ["/collections/{id}", "get"],
    ["/collections/{id}", "patch"],
    ["/collections/{id}", "delete"],
    ["/collections/{id}/models", "post"],
    ["/collections/{id}/models", "delete"],
    ["/openapi.json", "get"],
  ];

  it("returns an OpenAPI 3.1 document without a key that lists every route", async () => {
    const res = await call(openapi.GET, "/api/v1/openapi.json", {});
    expect(res.status).toBe(200);
    expect(res.body.openapi).toMatch(/^3\.1\./);
    expect(res.body.servers).toEqual([{ url: "/api/v1" }]);
    for (const [path, method] of EXPECTED) {
      expect(res.body.paths[path], `${method} ${path}`).toHaveProperty(method);
    }
    expect(Object.keys(res.body.paths).sort()).toEqual(
      [...new Set(EXPECTED.map(([p]) => p))].sort(),
    );
  });

  it("derives bodies and query parameters from the Zod schemas", async () => {
    const { body } = await call(openapi.GET, "/api/v1/openapi.json", {});
    const create =
      body.paths["/models"].post.requestBody.content["application/json"].schema;
    expect(create.required).toContain("title");
    expect(create.properties.license.enum).toContain("cc-by-4.0");
    const search = body.paths["/models/search"].get.parameters;
    expect(search.find((p: { name: string }) => p.name === "q")).toMatchObject({
      in: "query",
      required: true,
    });
    const fmt = body.paths["/models/{id}/download"].get.parameters;
    expect(
      fmt.find((p: { name: string }) => p.name === "format").required,
    ).toBe(true);
    const id = body.paths["/models/{id}"].get.parameters.find(
      (p: { name: string }) => p.name === "id",
    );
    expect(id).toMatchObject({ in: "path", required: true });
    expect(body.components.securitySchemes.bearer).toMatchObject({
      type: "http",
      scheme: "bearer",
    });
    expect(body.paths["/models"].post.security).toEqual([{ bearer: [] }]);
    expect(body.paths["/models"].get.security ?? []).toEqual([]);
  });
});

describe("route files", () => {
  it("hold no SQL", () => {
    const dir = new URL("../../src/app/api/v1/", import.meta.url);
    const paths = [
      "categories/route.ts",
      "tags/route.ts",
      "requests/route.ts",
      "requests/[id]/route.ts",
      "requests/[id]/claim/route.ts",
      "requests/[id]/fulfill/route.ts",
      "requests/[id]/cancel/route.ts",
      "openapi.json/route.ts",
    ];
    for (const p of paths) {
      expect(readFileSync(new URL(p, dir), "utf8")).not.toMatch(
        /drizzle-orm|@\/server\/db\/schema|\.select\(|\.insert\(|\bsql`/,
      );
    }
  });
});

describe("request note privacy and PATCH", () => {
  const NOTE = "private note text";

  async function noted() {
    const res = await call(
      requests.POST,
      "/x",
      {},
      {
        method: "POST",
        body: { title: "Noted", prompt: "p", note: NOTE },
        key: requesterRw,
      },
    );
    expect(res.status).toBe(201);
    return res.body as { id: string; note?: string };
  }

  async function viewers() {
    const stranger = await createTestUser(ctx.db);
    const admin = await createTestUser(ctx.db, { role: "admin" });
    return {
      strangerRw: (await createTestApiKey(stranger.id, "read+write")).key,
      strangerRead: (await createTestApiKey(stranger.id, "read")).key,
      adminKey: (await createTestApiKey(admin.id, "read")).key,
    };
  }

  it("returns the note on create only to the requester", async () => {
    const made = await noted();
    expect(made.note).toBe(NOTE);
  });

  it("hides the note from anonymous viewers and other users on GET and list", async () => {
    const made = await noted();
    await call(
      claim.POST,
      "/x",
      { id: made.id },
      { method: "POST", key: workerRw },
    );
    const v = await viewers();
    for (const key of [undefined, v.strangerRw, v.strangerRead]) {
      const one = await call(oneRequest.GET, "/x", { id: made.id }, { key });
      expect(one.status).toBe(200);
      expect("note" in one.body).toBe(false);
      const list = await call(requests.GET, "/x?limit=60", {}, { key });
      const row = list.body.items.find((r: { id: string }) => r.id === made.id);
      expect(row).toBeDefined();
      expect("note" in row).toBe(false);
      expect(JSON.stringify(list.body)).not.toContain(NOTE);
    }
  });

  it("shows the note to the requester, a read key of the requester, the claimer, and an admin", async () => {
    const made = await noted();
    await call(
      claim.POST,
      "/x",
      { id: made.id },
      { method: "POST", key: workerRw },
    );
    const v = await viewers();
    for (const key of [requesterRw, requesterRead, workerRw, v.adminKey]) {
      const one = await call(oneRequest.GET, "/x", { id: made.id }, { key });
      expect(one.body.note).toBe(NOTE);
      const list = await call(requests.GET, "/x?limit=60", {}, { key });
      const row = list.body.items.find((r: { id: string }) => r.id === made.id);
      expect(row.note).toBe(NOTE);
    }
  });

  it("shows the note in the claim response to the claimer only", async () => {
    const made = await noted();
    const res = await call(
      claim.POST,
      "/x",
      { id: made.id },
      { method: "POST", key: workerRw },
    );
    expect(res.body.note).toBe(NOTE);
    const cancelled = await call(
      cancel.POST,
      "/x",
      { id: made.id },
      { method: "POST", key: requesterRw },
    );
    expect(cancelled.body.note).toBe(NOTE);
  });

  it("returns an images array on every view", async () => {
    const made = await noted();
    const one = await call(oneRequest.GET, "/x", { id: made.id });
    expect(one.body.images).toEqual([]);
    expect(one.body.apiKeyId).toBeUndefined();
  });

  it("patches an open request for the requester and nobody else", async () => {
    const made = await noted();
    const v = await viewers();
    const patch = (key: string, body: unknown) =>
      call(
        oneRequest.PATCH,
        "/x",
        { id: made.id },
        { method: "PATCH", body, key },
      );
    expect((await patch(v.strangerRw, { title: "No" })).status).toBe(403);
    expect((await patch(requesterRead, { title: "No" })).status).toBe(403);
    const ok = await patch(requesterRw, { title: "New title", note: "new" });
    expect(ok.status).toBe(200);
    expect(ok.body.title).toBe("New title");
    expect(ok.body.note).toBe("new");
    expect((await patch(requesterRw, { title: "" })).status).toBe(400);
    expect((await patch(requesterRw, { note: "x".repeat(4001) })).status).toBe(
      400,
    );
    await call(
      claim.POST,
      "/x",
      { id: made.id },
      { method: "POST", key: workerRw },
    );
    expect((await patch(requesterRw, { title: "Late" })).status).toBe(409);
    const after = await call(oneRequest.GET, "/x", { id: made.id });
    expect(after.body.title).toBe("New title");
  });
});

describe("search routes", () => {
  const routes = [
    ["/api/v1/models/search", modelSearch.GET],
    ["/api/v1/kits/search", kitSearch.GET],
    ["/api/v1/collections/search", collectionSearch.GET],
  ] as const;

  it("returns an empty page, not an error, for an empty or blank q", async () => {
    for (const [path, handler] of routes) {
      for (const q of ["", "%20%20"]) {
        const res = await call(handler, `${path}?q=${q}`, {});
        expect(res.status, `${path} q=${q}`).toBe(200);
        expect(res.body.items).toEqual([]);
        expect(res.body.nextCursor).toBeNull();
      }
    }
  });

  it("rejects a q of 201 characters and accepts 200", async () => {
    for (const [path, handler] of routes) {
      const long = await call(handler, `${path}?q=${"a".repeat(201)}`, {});
      expect(long.status, path).toBe(400);
      expect(long.body.error.code).toBe("invalid_input");
      const max = await call(handler, `${path}?q=${"a".repeat(200)}`, {});
      expect(max.status, path).toBe(200);
    }
  });
});
