import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { POST as testLogin } from "@/app/api/test/login/route";
import * as downloadRoute from "@/app/api/v1/models/[id]/download/route";
import * as modelsRoute from "@/app/api/v1/models/route";
import { apiRoute, errorResponse } from "@/server/api/handler";
import { auth } from "@/server/auth/auth";
import { auditLog, model, modelFile } from "@/server/db/schema";
import { AppError } from "@/server/services/errors";
import { createUpload } from "@/server/services/files";
import { createModel, listModels } from "@/server/services/models";
import { createReport } from "@/server/services/reports";
import { createRequest } from "@/server/services/requests";
import { relatedModels } from "@/server/services/search";
import type { Actor } from "@/server/services/types";
import { renderThumbnailJob } from "@/worker/jobs/render-thumbnail";
import {
  bindAuthToTestDb,
  createTestApiKey,
  createTestUser,
} from "./helpers/auth";
import { setupTestDb } from "./helpers/db";
import { call } from "./helpers/http";
import { createTestStorage } from "./helpers/storage";

const ctx = setupTestDb();
bindAuthToTestDb(ctx);
const storage = createTestStorage();

function actorOf(userId: string, extra: Partial<Actor> = {}): Actor {
  return {
    userId,
    role: "user",
    apiKeyId: null,
    permission: "read+write",
    channel: "rest",
    ...extra,
  };
}

async function code(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
  return null;
}

describe("errorResponse", () => {
  it("maps an AppError to its status and the one error shape", async () => {
    const res = errorResponse(new AppError("not_found", "Model not found"));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: "not_found", message: "Model not found" },
    });
  });

  it("maps an unknown error to internal with no stack trace and no cause text", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = errorResponse(new Error("select * from secret_table failed"));
    spy.mockRestore();
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({
      error: { code: "internal", message: "Internal server error." },
    });
    expect(text).not.toMatch(/secret_table|select|stack|\bat\s/i);
  });

  it("maps a Zod error to invalid_input", async () => {
    const parsed = z.object({ a: z.string() }).safeParse({});
    if (parsed.success) throw new Error("expected a failure");
    const res = errorResponse(parsed.error);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_input");
  });
});

describe("apiRoute", () => {
  const echo = apiRoute<{ id: string }>(
    { auth: "public", route: "/test" },
    async (c) => ({
      actor: c.actor?.userId ?? null,
      id: c.params.id,
    }),
  );
  const write = apiRoute<Record<string, never>>(
    { auth: "write", route: "/test" },
    async (c) => ({ userId: c.actor?.userId, channel: c.actor?.channel }),
  );
  const read = apiRoute<Record<string, never>>(
    { auth: "read", route: "/test" },
    async () => ({
      ok: true,
    }),
  );

  it("passes resolved params and a null actor on a public route", async () => {
    const res = await call(echo, "/x", { id: "abc" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ actor: null, id: "abc" });
  });

  it("returns 401 for a write route without a key", async () => {
    const res = await call(write, "/x", {}, { method: "POST" });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("unauthorized");
  });

  it("returns 403 for a read key and runs for a read+write key", async () => {
    const owner = await createTestUser(ctx.db);
    const readKey = await createTestApiKey(owner.id, "read");
    const writeKey = await createTestApiKey(owner.id, "read+write");
    const denied = await call(write, "/x", {}, { key: readKey.key });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe("forbidden");
    const allowed = await call(write, "/x", {}, { key: writeKey.key });
    expect(allowed.status).toBe(200);
    expect(allowed.body).toEqual({ userId: owner.id, channel: "rest" });
    expect((await call(read, "/x", {}, { key: readKey.key })).status).toBe(200);
  });

  it("ignores a key in the query string", async () => {
    const owner = await createTestUser(ctx.db);
    const { key } = await createTestApiKey(owner.id, "read+write");
    const res = await call(write, `/x?api_key=${key}`, {}, { method: "POST" });
    expect(res.status).toBe(401);
    const open = await call(echo, `/x?api_key=${key}`, { id: "1" });
    expect(open.body.actor).toBeNull();
  });

  it("accepts a session cookie only on public routes, never on read or write routes", async () => {
    const login = await testLogin(
      new Request("http://localhost:3100/api/test/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "session@example.test",
          name: "Session",
          role: "user",
        }),
      }),
    );
    expect(login.status).toBe(200);
    const cookie = (login.headers.getSetCookie()[0] ?? "").split(";")[0];
    expect(cookie).not.toBe("");
    const headers = { cookie };

    const open = await call(echo, "/x", { id: "1" }, { headers });
    expect(open.body.actor).not.toBeNull();

    const post = await call(
      modelsRoute.POST,
      "/api/v1/models",
      {},
      { method: "POST", body: { title: "Cookie" }, headers },
    );
    expect(post.status).toBe(401);
    expect(post.body.error.code).toBe("unauthorized");

    const dl = await call(
      downloadRoute.GET,
      "/api/v1/models/x/download?format=glb",
      { id: "x" },
      { headers },
    );
    expect(dl.status).toBe(401);
    expect(
      (await call(write, "/x", {}, { method: "POST", headers })).status,
    ).toBe(401);
    expect((await call(read, "/x", {}, { headers })).status).toBe(401);
  });

  it("returns 401 for a bad Bearer key", async () => {
    const res = await call(read, "/x", {}, { key: "mlk_not_a_real_key" });
    expect(res.status).toBe(401);
  });

  it("returns invalid_input for a malformed JSON body", async () => {
    const parse = apiRoute<Record<string, never>>(
      { auth: "public", route: "/test" },
      async (c) => c.req.json(),
    );
    const res = await call(parse, "/x", {}, { method: "POST", body: "{nope" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
  });

  it("hides the message of an unknown error", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const boom = apiRoute<Record<string, never>>(
      { auth: "public", route: "/test" },
      async () => {
        throw new Error("insert into audit_log failed");
      },
    );
    const res = await call(boom, "/x", {});
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: { code: "internal", message: "Internal server error." },
    });
  });
});

describe("carried debt", () => {
  it("auth Proxy answers the in operator", () => {
    expect("api" in auth).toBe(true);
    expect("no_such_member" in auth).toBe(false);
  });

  it("rejects a download cursor above 2147483647 as invalid_input", async () => {
    const owner = await createTestUser(ctx.db);
    const cursor = Buffer.from(
      JSON.stringify(["2147483648", randomUUID()]),
    ).toString("base64url");
    expect(
      await code(
        listModels(ctx.db, actorOf(owner.id), {
          sort: "downloads",
          limit: 10,
          cursor,
        }),
      ),
    ).toBe("invalid_input");
  });

  it("clamps the related limit to 1..24", async () => {
    const owner = await createTestUser(ctx.db);
    const actor = actorOf(owner.id);
    const made = [];
    for (let i = 0; i < 27; i++) {
      made.push(
        await createModel(ctx.db, actor, {
          title: `Clamp ${i}`,
          category: "clamp-cat",
        }),
      );
    }
    await ctx.db
      .update(model)
      .set({ status: "ready" })
      .where(eq(model.ownerId, owner.id));
    const source = made[0].id;
    expect(await relatedModels(ctx.db, actor, source, 0)).toHaveLength(1);
    expect(await relatedModels(ctx.db, actor, source, -5)).toHaveLength(1);
    expect(await relatedModels(ctx.db, actor, source, 1000)).toHaveLength(24);
  });

  it("rejects an unknown report reason at runtime", async () => {
    const owner = await createTestUser(ctx.db);
    const actor = actorOf(owner.id);
    const created = await createModel(ctx.db, actor, { title: "Reported" });
    await ctx.db
      .update(model)
      .set({ status: "ready" })
      .where(eq(model.id, created.id));
    expect(
      await code(
        createReport(ctx.db, actor, created.id, {
          reason: "bogus" as "spam",
        }),
      ),
    ).toBe("invalid_input");
  });

  it("limits a key separately from its user", async () => {
    const owner = await createTestUser(ctx.db);
    const keyId = randomUUID();
    // 30 calls fit the request bucket. The 31st call of one key must fail,
    // even when each call comes from a fresh user.
    for (let i = 0; i < 30; i++) {
      const other = await createTestUser(ctx.db);
      await createRequest(ctx.db, actorOf(other.id, { apiKeyId: keyId }), {
        title: `t${i}`,
        prompt: "p",
      }).catch(() => undefined);
    }
    const last = await createTestUser(ctx.db);
    expect(
      await code(
        createRequest(ctx.db, actorOf(last.id, { apiKeyId: keyId }), {
          title: "over",
          prompt: "p",
        }),
      ),
    ).toBe("rate_limited");
    void owner;
  });

  it("holds the daily upload cap under concurrent calls", async () => {
    const owner = await createTestUser(ctx.db);
    const actor = actorOf(owner.id);
    const created = await createModel(ctx.db, actor, { title: "Upload cap" });
    // The default cap is 50. Seed 48 uploads, so 2 more calls fit.
    await ctx.db.insert(auditLog).values(
      Array.from({ length: 48 }, () => ({
        actorUserId: owner.id,
        action: "upload.create",
        targetType: "upload",
        targetId: randomUUID(),
      })),
    );
    const kinds = ["fbx", "obj", "stl", "usdz", "zip"] as const;
    const results = await Promise.all(
      kinds.map((kind) =>
        code(
          createUpload(ctx.db, storage, actor, created.id, {
            kind,
            filename: `a.${kind}`,
            sizeBytes: 10,
            contentType: "application/octet-stream",
          }),
        ),
      ),
    );
    expect(results.filter((r) => r === null)).toHaveLength(2);
    expect(results.filter((r) => r === "rate_limited")).toHaveLength(3);
  });

  it("passes MAX_GLB_BYTES to getBuffer in the thumbnail job", async () => {
    const owner = await createTestUser(ctx.db);
    const created = await createModel(ctx.db, actorOf(owner.id), {
      title: "Thumb",
    });
    await ctx.db.insert(modelFile).values({
      modelId: created.id,
      kind: "glb",
      storageKey: `models/${created.id}/glb.glb`,
      sizeBytes: 10,
      status: "ready",
    });
    const seen: (number | undefined)[] = [];
    const fake = {
      ...storage,
      head: async () => ({ size: 10 }),
      getBuffer: async (_key: string, max?: number) => {
        seen.push(max);
        return Buffer.from("x");
      },
      put: async () => undefined,
    };
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await renderThumbnailJob(
      { db: ctx.db, storage: fake, render: async () => Buffer.from("w") },
      { modelId: created.id },
    ).catch(() => undefined);
    spy.mockRestore();
    expect(seen).toEqual([Number(process.env.MAX_GLB_BYTES ?? 209715200)]);
  });
});
