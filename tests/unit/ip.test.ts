import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { hashIp } from "@/server/auth/ip";
import { loadTestEnv } from "../../env-test";

beforeAll(() => {
  for (const [name, value] of Object.entries(loadTestEnv())) {
    vi.stubEnv(name, value);
  }
});

const fwd = (value: string) => new Headers({ "x-forwarded-for": value });

describe("hashIp", () => {
  it("returns a 64 character hex SHA-256 digest", () => {
    expect(hashIp(fwd("203.0.113.7"))).toMatch(/^[0-9a-f]{64}$/);
  });

  it("does not contain the raw IP and differs from an unsalted hash", () => {
    const hash = hashIp(fwd("203.0.113.7"));
    expect(hash).not.toContain("203.0.113.7");
    expect(hash).not.toBe(
      createHash("sha256").update("203.0.113.7").digest("hex"),
    );
  });

  it("is stable and uses only the first x-forwarded-for value", () => {
    expect(hashIp(fwd("203.0.113.7, 10.0.0.1"))).toBe(
      hashIp(fwd("203.0.113.7")),
    );
  });

  it("gives different hashes for different IPs", () => {
    expect(hashIp(fwd("203.0.113.7"))).not.toBe(hashIp(fwd("203.0.113.8")));
  });

  it("hashes a missing header to a stable value", () => {
    expect(hashIp(new Headers())).toMatch(/^[0-9a-f]{64}$/);
    expect(hashIp(new Headers())).toBe(hashIp(new Headers()));
  });
});
