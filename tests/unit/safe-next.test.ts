import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/safe-next";

describe("safeNext", () => {
  it("keeps a same-site path, query, and hash", () => {
    expect(safeNext("/models/x")).toBe("/models/x");
    expect(safeNext("/search?q=a%20b#top")).toBe("/search?q=a%20b#top");
  });

  it.each([
    "//evil.com",
    "/\\evil.com",
    "/%09/evil.com",
    "/%2F%2Fevil.com",
    "/%5Cevil.com",
    "/a/..//evil.com",
    "/.//evil.com",
    "/%2e//evil.com",
    "/%2e%2e//evil.com",
    "/a/%2e%2e//evil.com",
    "/./%2fevil.com",
    "/%2e/%2fevil.com",
    "/a/%2e%2e/%2f/evil.com",
    "/\t/evil.com",
    "https://evil.com",
    "javascript:alert(1)",
    "evil.com",
    "",
    null,
    undefined,
  ])("rejects %j", (value) => {
    expect(safeNext(value)).toBe("/");
  });
});
