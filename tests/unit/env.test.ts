import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const required = {
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  BETTER_AUTH_SECRET: "secret",
  BETTER_AUTH_URL: "http://localhost:3000",
  GOOGLE_CLIENT_ID: "id",
  GOOGLE_CLIENT_SECRET: "secret",
  S3_ENDPOINT: "http://localhost:8333",
  S3_PUBLIC_ENDPOINT: "http://localhost:8333",
  S3_REGION: "us-east-1",
  S3_ACCESS_KEY_ID: "key",
  S3_SECRET_ACCESS_KEY: "secret",
  S3_BUCKET: "bucket",
  IP_HASH_SALT: "salt",
};

async function loadGetEnv() {
  vi.resetModules();
  return (await import("@/lib/env")).getEnv;
}

describe("getEnv", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    for (const [key, value] of Object.entries(required)) vi.stubEnv(key, value);
    for (const key of [
      "ADMIN_EMAILS",
      "VOYAGE_API_KEY",
      "MAX_GLB_BYTES",
      "MAX_EXTRA_FILE_BYTES",
      "MAX_IMAGE_BYTES",
      "USER_STORAGE_CAP_BYTES",
      "USER_DAILY_UPLOADS",
      "TEST_AUTH",
    ]) {
      vi.stubEnv(key, undefined);
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("applies defaults", async () => {
    const env = (await loadGetEnv())();
    expect(env.ADMIN_EMAILS).toEqual([]);
    expect(env.VOYAGE_API_KEY).toBeUndefined();
    expect(env.MAX_GLB_BYTES).toBe(209715200);
    expect(env.MAX_EXTRA_FILE_BYTES).toBe(209715200);
    expect(env.MAX_IMAGE_BYTES).toBe(20971520);
    expect(env.USER_STORAGE_CAP_BYTES).toBe(5368709120);
    expect(env.USER_DAILY_UPLOADS).toBe(50);
    expect(env.TEST_AUTH).toBe(false);
  });

  it("parses the admin email list and numeric overrides", async () => {
    vi.stubEnv("ADMIN_EMAILS", "a@x.test, b@x.test ,");
    vi.stubEnv("USER_DAILY_UPLOADS", "7");
    vi.stubEnv("TEST_AUTH", "1");
    const env = (await loadGetEnv())();
    expect(env.ADMIN_EMAILS).toEqual(["a@x.test", "b@x.test"]);
    expect(env.USER_DAILY_UPLOADS).toBe(7);
    expect(env.TEST_AUTH).toBe(true);
  });

  it("throws when a required key is missing", async () => {
    vi.stubEnv("DATABASE_URL", undefined);
    const getEnv = await loadGetEnv();
    expect(() => getEnv()).toThrow(/DATABASE_URL/);
  });

  it("throws when a numeric key is invalid", async () => {
    vi.stubEnv("MAX_GLB_BYTES", "abc");
    const getEnv = await loadGetEnv();
    expect(() => getEnv()).toThrow(/MAX_GLB_BYTES/);
  });

  it("treats empty strings as unset for optional keys", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    vi.stubEnv("ADMIN_EMAILS", "");
    vi.stubEnv("MAX_GLB_BYTES", "");
    vi.stubEnv("USER_DAILY_UPLOADS", "");
    vi.stubEnv("TEST_AUTH", "");
    const env = (await loadGetEnv())();
    expect(env.VOYAGE_API_KEY).toBeUndefined();
    expect(env.ADMIN_EMAILS).toEqual([]);
    expect(env.MAX_GLB_BYTES).toBe(209715200);
    expect(env.USER_DAILY_UPLOADS).toBe(50);
    expect(env.TEST_AUTH).toBe(false);
  });

  it("still rejects an empty required key", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const getEnv = await loadGetEnv();
    expect(() => getEnv()).toThrow(/DATABASE_URL/);
  });

  it("parses once and caches the result", async () => {
    const getEnv = await loadGetEnv();
    const first = getEnv();
    vi.stubEnv("USER_DAILY_UPLOADS", "99");
    expect(getEnv()).toBe(first);
  });
});

describe("unit project environment", () => {
  it("sets VOYAGE_API_KEY to empty even when the host sets it", () => {
    expect(process.env.VOYAGE_API_KEY).toBe("");
  });
});
