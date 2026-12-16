import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkRateLimit } from "@/server/auth/rate-limit";
import { AppError } from "@/server/services/errors";

function codeOf(fn: () => void): string | null {
  try {
    fn();
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
  return null;
}

describe("checkRateLimit", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("allows 30 search_anon calls per minute and rejects the 31st", () => {
    for (let i = 0; i < 30; i++) {
      expect(codeOf(() => checkRateLimit("search_anon", "ip-a"))).toBeNull();
    }
    expect(codeOf(() => checkRateLimit("search_anon", "ip-a"))).toBe(
      "rate_limited",
    );
  });

  it("rejects the 31st call at t=2s after 30 calls at t=0", () => {
    for (let i = 0; i < 30; i++) checkRateLimit("search_anon", "ip-s");
    vi.advanceTimersByTime(2_000);
    expect(codeOf(() => checkRateLimit("search_anon", "ip-s"))).toBe(
      "rate_limited",
    );
  });

  it("allows calls again after the window passes", () => {
    for (let i = 0; i < 30; i++) checkRateLimit("search_anon", "ip-b");
    expect(codeOf(() => checkRateLimit("search_anon", "ip-b"))).toBe(
      "rate_limited",
    );
    vi.advanceTimersByTime(60_001);
    for (let i = 0; i < 30; i++) {
      expect(codeOf(() => checkRateLimit("search_anon", "ip-b"))).toBeNull();
    }
    expect(codeOf(() => checkRateLimit("search_anon", "ip-b"))).toBe(
      "rate_limited",
    );
  });

  it("keeps keys independent", () => {
    for (let i = 0; i < 30; i++) checkRateLimit("search_anon", "ip-c");
    expect(codeOf(() => checkRateLimit("search_anon", "ip-d"))).toBeNull();
  });

  it.each([
    ["upload", 60],
    ["download", 120],
    ["request", 30],
    ["report", 20],
  ] as const)("limits %s to %i per hour", (bucket, limit) => {
    for (let i = 0; i < limit; i++) {
      expect(codeOf(() => checkRateLimit(bucket, "user-1"))).toBeNull();
    }
    expect(codeOf(() => checkRateLimit(bucket, "user-1"))).toBe("rate_limited");
  });

  it("keeps buckets independent for the same key", () => {
    for (let i = 0; i < 20; i++) checkRateLimit("report", "user-2");
    expect(codeOf(() => checkRateLimit("report", "user-2"))).toBe(
      "rate_limited",
    );
    expect(codeOf(() => checkRateLimit("request", "user-2"))).toBeNull();
  });

  it("bounds stored keys and evicts the oldest first", () => {
    for (let i = 0; i < 30; i++) checkRateLimit("search_anon", "evict-first");
    expect(codeOf(() => checkRateLimit("search_anon", "evict-first"))).toBe(
      "rate_limited",
    );
    for (let i = 0; i < 10_000; i++) checkRateLimit("search_anon", `fill-${i}`);
    expect(
      codeOf(() => checkRateLimit("search_anon", "evict-first")),
    ).toBeNull();
  });
});
