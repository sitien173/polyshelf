import { describe, expect, it } from "vitest";
import { AppError, httpStatus } from "@/server/services/errors";
import { toSlug } from "@/server/services/slug";

describe("toSlug", () => {
  it("strips Vietnamese diacritics", () => {
    expect(toSlug("Xe Hơi Đẹp")).toBe("xe-hoi-dep");
  });

  it("lowercases and collapses separators", () => {
    expect(toSlug("  Hello,   World!! ")).toBe("hello-world");
  });

  it("limits the slug to 80 characters without a trailing hyphen", () => {
    const slug = toSlug(`${"a".repeat(79)} b`);
    expect(slug).toBe("a".repeat(79));
    expect(toSlug("a".repeat(100))).toHaveLength(80);
  });

  it("throws invalid_input on an empty result", () => {
    for (const input of ["", "   ", "!!!"]) {
      expect(() => toSlug(input)).toThrow(AppError);
      try {
        toSlug(input);
      } catch (error) {
        expect((error as AppError).code).toBe("invalid_input");
      }
    }
  });
});

describe("httpStatus", () => {
  it("maps codes to HTTP statuses", () => {
    expect(httpStatus("not_found")).toBe(404);
    expect(httpStatus("forbidden")).toBe(403);
    expect(httpStatus("invalid_input")).toBe(400);
  });
});
