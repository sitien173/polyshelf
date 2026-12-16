import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { actorFromHeaders } from "@/server/auth/actor";
import { apikey } from "@/server/db/schema";
import {
  createApiKey,
  listApiKeys,
  revokeApiKey,
} from "@/server/services/api-keys";
import { AppError } from "@/server/services/errors";
import type { Actor } from "@/server/services/types";
import { bindAuthToTestDb, createTestUser } from "./helpers/auth";
import { setupTestDb } from "./helpers/db";

const ctx = setupTestDb();
bindAuthToTestDb(ctx);

function webActor(userId: string): Actor {
  return {
    userId,
    role: "user",
    apiKeyId: null,
    permission: "read+write",
    channel: "web",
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

describe("createApiKey", () => {
  it("returns the key once and stores only a hash", async () => {
    const u = await createTestUser(ctx.db);
    const created = await createApiKey(webActor(u.id), {
      name: "ci",
      permission: "read",
      expiresInDays: null,
    });
    expect(created.key.startsWith("mlk_")).toBe(true);
    expect(created.key.startsWith(created.start)).toBe(true);
    const [row] = await ctx.db
      .select()
      .from(apikey)
      .where(eq(apikey.id, created.id));
    expect(row.key).not.toBe(created.key);
    expect(row.key).not.toContain(created.key);
    expect(row.referenceId).toBe(u.id);
  });

  it("produces a key that resolves through actorFromHeaders", async () => {
    const u = await createTestUser(ctx.db);
    const created = await createApiKey(webActor(u.id), {
      name: "rw",
      permission: "read+write",
      expiresInDays: 30,
    });
    const actor = await actorFromHeaders(
      new Headers({ authorization: `Bearer ${created.key}` }),
      "mcp",
      { allowSession: false },
    );
    expect(actor?.permission).toBe("read+write");
    expect(actor?.apiKeyId).toBe(created.id);
    const [row] = await ctx.db
      .select()
      .from(apikey)
      .where(eq(apikey.id, created.id));
    expect(row.expiresAt).not.toBeNull();
  });

  it("rejects a non-web actor with forbidden", async () => {
    const u = await createTestUser(ctx.db);
    for (const channel of ["rest", "mcp"] as const) {
      expect(
        await code(
          createApiKey(
            { ...webActor(u.id), channel },
            { name: "x", permission: "read", expiresInDays: null },
          ),
        ),
      ).toBe("forbidden");
    }
  });

  it("rejects a web actor that authenticated with an API key", async () => {
    const u = await createTestUser(ctx.db);
    const actor = {
      ...webActor(u.id),
      apiKeyId: "some-key",
      permission: "read" as const,
    };
    const input = {
      name: "x",
      permission: "read+write" as const,
      expiresInDays: null,
    };
    expect(await code(createApiKey(actor, input))).toBe("forbidden");
    expect(await code(listApiKeys(actor))).toBe("forbidden");
    expect(await code(revokeApiKey(actor, "x"))).toBe("forbidden");
  });

  it("rejects an empty name and an out-of-range expiry", async () => {
    const u = await createTestUser(ctx.db);
    const actor = webActor(u.id);
    expect(
      await code(
        createApiKey(actor, {
          name: " ",
          permission: "read",
          expiresInDays: null,
        }),
      ),
    ).toBe("invalid_input");
    expect(
      await code(
        createApiKey(actor, {
          name: "x",
          permission: "read",
          expiresInDays: 0,
        }),
      ),
    ).toBe("invalid_input");
  });
});

describe("listApiKeys", () => {
  it("never returns the full key or its hash", async () => {
    const u = await createTestUser(ctx.db);
    const actor = webActor(u.id);
    const created = await createApiKey(actor, {
      name: "listed",
      permission: "read",
      expiresInDays: null,
    });
    const items = await listApiKeys(actor);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: created.id,
      name: "listed",
      start: created.start,
      permission: "read",
    });
    const [row] = await ctx.db
      .select()
      .from(apikey)
      .where(eq(apikey.id, created.id));
    const text = JSON.stringify(items);
    expect(text).not.toContain(created.key);
    expect(text).not.toContain(row.key);
    expect(Object.keys(items[0])).not.toContain("key");
  });

  it("lists only the keys of the actor", async () => {
    const a = await createTestUser(ctx.db);
    const b = await createTestUser(ctx.db);
    await createApiKey(webActor(a.id), {
      name: "a",
      permission: "read",
      expiresInDays: null,
    });
    expect(await listApiKeys(webActor(b.id))).toEqual([]);
  });

  it("rejects a non-web actor", async () => {
    const u = await createTestUser(ctx.db);
    expect(
      await code(listApiKeys({ ...webActor(u.id), channel: "rest" })),
    ).toBe("forbidden");
  });
});

describe("revokeApiKey", () => {
  it("makes the key resolve to null", async () => {
    const u = await createTestUser(ctx.db);
    const actor = webActor(u.id);
    const created = await createApiKey(actor, {
      name: "gone",
      permission: "read",
      expiresInDays: null,
    });
    const headers = new Headers({ authorization: `Bearer ${created.key}` });
    expect(
      await actorFromHeaders(headers, "rest", { allowSession: false }),
    ).not.toBeNull();
    await revokeApiKey(actor, created.id);
    expect(
      await actorFromHeaders(headers, "rest", { allowSession: false }),
    ).toBeNull();
    expect(await listApiKeys(actor)).toEqual([]);
  });

  it("does not revoke the key of another user", async () => {
    const a = await createTestUser(ctx.db);
    const b = await createTestUser(ctx.db);
    const created = await createApiKey(webActor(a.id), {
      name: "mine",
      permission: "read",
      expiresInDays: null,
    });
    expect(await code(revokeApiKey(webActor(b.id), created.id))).toBe(
      "not_found",
    );
    expect(await listApiKeys(webActor(a.id))).toHaveLength(1);
  });

  it("rejects a non-web actor", async () => {
    const u = await createTestUser(ctx.db);
    expect(
      await code(revokeApiKey({ ...webActor(u.id), channel: "mcp" }, "x")),
    ).toBe("forbidden");
  });
});
