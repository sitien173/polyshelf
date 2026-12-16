import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateGlb } from "@/worker/glb/validate";

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/${name}`, import.meta.url));
const limits = { maxTextureSize: 8192, maxVertices: 5_000_000 };

/** Rebuilds a GLB with a changed JSON chunk and the same BIN chunk. */
function withJson(
  glb: Buffer,
  change: (json: Record<string, unknown[]>) => void,
) {
  const jsonLength = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString("utf8"));
  change(json);
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const rest = glb.subarray(20 + jsonLength);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + text.length + rest.length, 8);
  header.writeUInt32LE(text.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([header, text, rest]);
}

describe("validateGlb", () => {
  it.each(["cube.glb", "chair.glb"])("accepts %s", async (name) => {
    const result = await validateGlb(fixture(name), limits);
    expect(result.report.reasons).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it("validates a GLB that sits at an offset inside a larger buffer", async () => {
    const glb = fixture("cube.glb");
    const pool = Buffer.alloc(glb.length + 64);
    glb.copy(pool, 7);
    const slice = pool.subarray(7, 7 + glb.length);
    expect(slice.byteOffset).not.toBe(0);
    const result = await validateGlb(slice, limits);
    expect(result.report.reasons).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it("accepts a valid GLB with more than 100 info issues", async () => {
    // Real exports often have many unused objects. Each one is an info issue.
    const glb = withJson(fixture("cube.glb"), (json) => {
      json.materials = [
        ...(json.materials ?? []),
        ...Array.from({ length: 150 }, (_, i) => ({ name: `unused-${i}` })),
      ];
    });
    const result = await validateGlb(glb, limits);
    expect(result.report.reasons).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.report.vertices).toBeGreaterThan(0);
  });

  it("rejects an external uri with a reason", async () => {
    const result = await validateGlb(fixture("external-uri.glb"), limits);
    expect(result.ok).toBe(false);
    expect(result.report.reasons.join(" ")).toMatch(/external uri/i);
  });

  it("rejects a file without the glTF magic", async () => {
    const result = await validateGlb(fixture("not-a-glb.glb"), limits);
    expect(result.ok).toBe(false);
    expect(result.report.reasons.join(" ")).toMatch(/magic/i);
  });

  it("rejects a declared length that differs from the buffer length", async () => {
    const result = await validateGlb(
      fixture("cube.glb").subarray(0, -4),
      limits,
    );
    expect(result.ok).toBe(false);
    expect(result.report.reasons.join(" ")).toMatch(/length/i);
  });

  it("rejects a version other than 2", async () => {
    const buf = Buffer.from(fixture("cube.glb"));
    buf.writeUInt32LE(1, 4);
    const result = await validateGlb(buf, limits);
    expect(result.ok).toBe(false);
    expect(result.report.reasons.join(" ")).toMatch(/version/i);
  });

  it("rejects a model above the vertex limit", async () => {
    const result = await validateGlb(fixture("cube.glb"), {
      ...limits,
      maxVertices: 10,
    });
    expect(result.ok).toBe(false);
    expect(result.report.reasons.join(" ")).toMatch(/vertices/i);
  });
});
