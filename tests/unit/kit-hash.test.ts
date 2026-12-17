import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { kitBuildHash } from "@/server/services/kit-zip";

type Member = Parameters<typeof kitBuildHash>[1][number];

const member = (over: Partial<Member> = {}): Member => ({
  modelId: "00000000-0000-4000-8000-000000000001",
  title: "Chair",
  license: "cc0",
  fileShas: ["aaa", "bbb"],
  ...over,
});
const other = member({
  modelId: "00000000-0000-4000-8000-000000000002",
  title: "Cube",
  fileShas: ["ccc"],
});
const base = kitBuildHash({ title: "Kit" }, [member(), other]);

describe("kitBuildHash", () => {
  it("returns a SHA-256 hex digest that equal inputs repeat", () => {
    expect(base).toMatch(/^[0-9a-f]{64}$/);
    expect(kitBuildHash({ title: "Kit" }, [member(), other])).toBe(base);
  });

  it.each([
    ["kit title", { title: "Kit 2" }, [member(), other]],
    ["member order", { title: "Kit" }, [other, member()]],
    ["member removal", { title: "Kit" }, [member()]],
    [
      "model id",
      { title: "Kit" },
      [member({ modelId: "00000000-0000-4000-8000-000000000009" }), other],
    ],
    ["member title", { title: "Kit" }, [member({ title: "Stool" }), other]],
    ["license", { title: "Kit" }, [member({ license: "cc-by-4.0" }), other]],
    [
      "file sha",
      { title: "Kit" },
      [member({ fileShas: ["aaa", "zzz"] }), other],
    ],
    [
      "added file",
      { title: "Kit" },
      [member({ fileShas: ["aaa", "bbb", "c"] }), other],
    ],
    ["removed file", { title: "Kit" }, [member({ fileShas: ["aaa"] }), other]],
  ])("changes when the %s changes", (_name, kit, members) => {
    expect(kitBuildHash(kit, members)).not.toBe(base);
  });

  it("does not confuse the split of values between fields", () => {
    const a = kitBuildHash({ title: "Kit" }, [
      member({ fileShas: ["ab", "c"] }),
    ]);
    const b = kitBuildHash({ title: "Kit" }, [
      member({ fileShas: ["a", "bc"] }),
    ]);
    expect(a).not.toBe(b);
    const c = kitBuildHash({ title: "Kit" }, [
      member({ title: "AB", license: "C" }),
    ]);
    const d = kitBuildHash({ title: "Kit" }, [
      member({ title: "A", license: "BC" }),
    ]);
    expect(c).not.toBe(d);
  });

  it("includes format version 3, so ZIPs of the old layout build again", () => {
    const digest = (version: number) =>
      createHash("sha256")
        .update(
          JSON.stringify([
            version,
            "Kit",
            [member(), other].map((m) => [
              m.modelId,
              m.fileShas,
              m.license,
              m.title,
            ]),
            false,
          ]),
        )
        .digest("hex");
    expect(base).toBe(digest(3));
    expect(base).not.toBe(digest(2));
  });

  it("changes when the kit is over the member limit", () => {
    expect(kitBuildHash({ title: "Kit" }, [member(), other], true)).not.toBe(
      base,
    );
  });

  it("takes two arguments and treats a missing flag as false", () => {
    // The plan interface is kitBuildHash(kit, members).
    expect(kitBuildHash({ title: "Kit" }, [member(), other])).toBe(
      kitBuildHash({ title: "Kit" }, [member(), other], false),
    );
  });
});
