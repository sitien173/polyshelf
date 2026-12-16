import { eq } from "drizzle-orm";
import { headers as nextHeaders } from "next/headers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as testLogin } from "@/app/api/test/login/route";
import {
  actorFromHeaders,
  getWebActor,
  requireActor,
} from "@/server/auth/actor";
import { apikey, user } from "@/server/db/schema";
import { AppError } from "@/server/services/errors";
import {
  bindAuthToTestDb,
  createTestApiKey,
  createTestUser,
} from "./helpers/auth";
import { setupTestDb } from "./helpers/db";

vi.mock("next/headers", () => ({ headers: vi.fn() }));

const ctx = setupTestDb();
bindAuthToTestDb(ctx);

const bearer = (key: string) => new Headers({ authorization: `Bearer ${key}` });

describe("actorFromHeaders with Bearer keys", () => {
  it("resolves a read key to its user with permission read", async () => {
    const u = await createTestUser(ctx.db, { role: "user" });
    const k = await createTestApiKey(u.id, "read");
    const actor = await actorFromHeaders(bearer(k.key), "rest", {
      allowSession: false,
    });
    expect(actor).toEqual({
      userId: u.id,
      role: "user",
      apiKeyId: k.id,
      permission: "read",
      channel: "rest",
    });
  });

  it("resolves a read+write key and keeps the admin role", async () => {
    const u = await createTestUser(ctx.db, { role: "admin" });
    const k = await createTestApiKey(u.id, "read+write");
    const actor = await actorFromHeaders(bearer(k.key), "mcp", {
      allowSession: false,
    });
    expect(actor?.permission).toBe("read+write");
    expect(actor?.role).toBe("admin");
    expect(actor?.channel).toBe("mcp");
  });

  it("returns null for an unknown key", async () => {
    const actor = await actorFromHeaders(bearer("mlk_nope"), "rest", {
      allowSession: false,
    });
    expect(actor).toBeNull();
  });

  it("returns null for an expired key", async () => {
    const u = await createTestUser(ctx.db);
    const k = await createTestApiKey(u.id, "read");
    await ctx.db
      .update(apikey)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(apikey.id, k.id));
    expect(
      await actorFromHeaders(bearer(k.key), "rest", { allowSession: false }),
    ).toBeNull();
  });

  it("returns null for a disabled key", async () => {
    const u = await createTestUser(ctx.db);
    const k = await createTestApiKey(u.id, "read");
    await ctx.db
      .update(apikey)
      .set({ enabled: false })
      .where(eq(apikey.id, k.id));
    expect(
      await actorFromHeaders(bearer(k.key), "rest", { allowSession: false }),
    ).toBeNull();
  });

  it("ignores the x-api-key header", async () => {
    const u = await createTestUser(ctx.db);
    const k = await createTestApiKey(u.id, "read");
    const actor = await actorFromHeaders(
      new Headers({ "x-api-key": k.key }),
      "rest",
      { allowSession: false },
    );
    expect(actor).toBeNull();
  });

  it("returns null without credentials", async () => {
    expect(
      await actorFromHeaders(new Headers(), "rest", { allowSession: true }),
    ).toBeNull();
  });
});

describe("requireActor", () => {
  it("throws unauthorized for null", () => {
    try {
      requireActor(null, "read");
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe("unauthorized");
    }
  });

  it("throws forbidden when a read actor needs read+write", async () => {
    const u = await createTestUser(ctx.db);
    const k = await createTestApiKey(u.id, "read");
    const actor = await actorFromHeaders(bearer(k.key), "rest", {
      allowSession: false,
    });
    expect(actor?.permission).toBe("read");
    try {
      requireActor(actor, "read+write");
      expect.unreachable();
    } catch (error) {
      expect((error as AppError).code).toBe("forbidden");
    }
    expect(requireActor(actor, "read")).toBe(actor);
  });
});

function loginRequest(body: unknown): Request {
  return new Request("http://localhost:3100/api/test/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function cookieFrom(response: Response): string {
  const header = response.headers.getSetCookie()[0] ?? "";
  return header.split(";")[0];
}

describe("POST /api/test/login and session actors", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("returns 404 when TEST_AUTH is unset", async () => {
    vi.stubEnv("TEST_AUTH", "");
    const res = await testLogin(
      loginRequest({ email: "off@example.test", name: "Off", role: "user" }),
    );
    expect(res.status).toBe(404);
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it("returns 404 when BETTER_AUTH_URL host is not local", async () => {
    vi.stubEnv("TEST_AUTH", "1");
    vi.stubEnv("BETTER_AUTH_URL", "https://library.example.com");
    const res = await testLogin(
      loginRequest({ email: "prod@example.test", name: "Prod", role: "user" }),
    );
    expect(res.status).toBe(404);
  });

  it("returns 200 under NODE_ENV production when TEST_AUTH is 1 and the host is 127.0.0.1", async () => {
    vi.stubEnv("TEST_AUTH", "1");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("BETTER_AUTH_URL", "http://127.0.0.1:3100");
    const res = await testLogin(
      loginRequest({ email: "loop@example.test", name: "Loop", role: "user" }),
    );
    expect(res.status).toBe(200);
  });

  it("creates a user with role user and sets a session cookie", async () => {
    const res = await testLogin(
      loginRequest({
        email: "plain@example.test",
        name: "Plain",
        role: "user",
      }),
    );
    expect(res.status).toBe(200);
    const [row] = await ctx.db
      .select()
      .from(user)
      .where(eq(user.email, "plain@example.test"));
    expect(row.role).toBe("user");
    const actor = await actorFromHeaders(
      new Headers({ cookie: cookieFrom(res) }),
      "web",
      { allowSession: true },
    );
    expect(actor).toEqual({
      userId: row.id,
      role: "user",
      apiKeyId: null,
      permission: "read+write",
      channel: "web",
    });
  });

  it("finds the same user on a second login", async () => {
    const body = { email: "twice@example.test", name: "Twice", role: "user" };
    await testLogin(loginRequest(body));
    await testLogin(loginRequest(body));
    const rows = await ctx.db
      .select()
      .from(user)
      .where(eq(user.email, "twice@example.test"));
    expect(rows).toHaveLength(1);
  });

  it("gives role admin to a user listed in ADMIN_EMAILS", async () => {
    const res = await testLogin(
      loginRequest({ email: "admin@example.test", name: "Boss", role: "user" }),
    );
    expect(res.status).toBe(200);
    const [row] = await ctx.db
      .select()
      .from(user)
      .where(eq(user.email, "admin@example.test"));
    expect(row.role).toBe("admin");
  });

  it("promotes an existing ADMIN_EMAILS user at sign-in", async () => {
    await ctx.db
      .update(user)
      .set({ role: "user" })
      .where(eq(user.email, "admin@example.test"));
    await testLogin(
      loginRequest({ email: "admin@example.test", name: "Boss", role: "user" }),
    );
    const [row] = await ctx.db
      .select()
      .from(user)
      .where(eq(user.email, "admin@example.test"));
    expect(row.role).toBe("admin");
  });

  it("honors role admin for other emails", async () => {
    const res = await testLogin(
      loginRequest({
        email: "other@example.test",
        name: "Other",
        role: "admin",
      }),
    );
    expect(res.status).toBe(200);
    const [row] = await ctx.db
      .select()
      .from(user)
      .where(eq(user.email, "other@example.test"));
    expect(row.role).toBe("admin");
  });

  it("ignores the session cookie when allowSession is false", async () => {
    const res = await testLogin(
      loginRequest({ email: "nocookie@example.test", name: "N", role: "user" }),
    );
    const actor = await actorFromHeaders(
      new Headers({ cookie: cookieFrom(res) }),
      "rest",
      { allowSession: false },
    );
    expect(actor).toBeNull();
  });

  it("ignores a key in the query string of the request", async () => {
    const u = await createTestUser(ctx.db);
    const k = await createTestApiKey(u.id, "read");
    const url = `http://localhost/api/v1/models?api_key=${k.key}&key=${k.key}`;
    const headers = new Request(url).headers;
    expect(
      await actorFromHeaders(headers, "rest", { allowSession: false }),
    ).toBeNull();
  });

  it("getWebActor ignores a Bearer key", async () => {
    const u = await createTestUser(ctx.db);
    const k = await createTestApiKey(u.id, "read");
    vi.mocked(nextHeaders).mockResolvedValue(
      new Headers({ authorization: `Bearer ${k.key}` }) as never,
    );
    expect(await getWebActor()).toBeNull();
  });

  it("getWebActor uses the session cookie and ignores a Bearer key", async () => {
    const login = await testLogin(
      loginRequest({ email: "webactor@example.test", name: "W", role: "user" }),
    );
    const owner = await createTestUser(ctx.db);
    const k = await createTestApiKey(owner.id, "read");
    vi.mocked(nextHeaders).mockResolvedValue(
      new Headers({
        cookie: cookieFrom(login),
        authorization: `Bearer ${k.key}`,
      }) as never,
    );
    const actor = await getWebActor();
    expect(actor?.apiKeyId).toBeNull();
    expect(actor?.channel).toBe("web");
    expect(actor?.userId).not.toBe(owner.id);
  });
});

describe("actorFromHeaders with banned users", () => {
  async function keyFor(ban: { banned: boolean; banExpires: Date | null }) {
    const u = await createTestUser(ctx.db);
    await ctx.db.update(user).set(ban).where(eq(user.id, u.id));
    return createTestApiKey(u.id, "read");
  }
  const resolve = (key: string) =>
    actorFromHeaders(bearer(key), "rest", { allowSession: false });

  it("rejects a user with an active ban and a ban with no expiry", async () => {
    const future = await keyFor({
      banned: true,
      banExpires: new Date(Date.now() + 3_600_000),
    });
    const forever = await keyFor({ banned: true, banExpires: null });
    expect(await resolve(future.key)).toBeNull();
    expect(await resolve(forever.key)).toBeNull();
  });

  it("allows a user whose ban expired in the past", async () => {
    const past = await keyFor({
      banned: true,
      banExpires: new Date(Date.now() - 3_600_000),
    });
    expect((await resolve(past.key))?.apiKeyId).toBe(past.id);
  });
});
