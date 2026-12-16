import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { glbStats } from "@/worker/glb/stats";

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/${name}`, import.meta.url));

describe("glbStats", () => {
  it("counts the cube", async () => {
    const buf = fixture("cube.glb");
    const stats = await glbStats(buf);
    expect(stats.triangles).toBe(12);
    expect(stats.vertices).toBe(24);
    expect(stats.materials).toBe(0);
    expect(stats.textures).toBe(0);
    expect(stats.sizeBytes).toBe(buf.length);
    // The fixture is 20 mm, and glTF units are meters.
    expect(stats.bbox.x).toBeCloseTo(0.02, 5);
    expect(stats.bbox.y).toBeCloseTo(0.02, 5);
    expect(stats.bbox.z).toBeCloseTo(0.02, 5);
  });

  it("counts the chair", async () => {
    const stats = await glbStats(fixture("chair.glb"));
    expect(stats.triangles).toBe(86);
    expect(stats.bbox.x).toBeCloseTo(0.04, 5);
    // Sculta is Z-up and glTF is Y-up, so the 82 mm height is on the y axis.
    expect(stats.bbox.y).toBeCloseTo(0.082, 5);
    expect(stats.bbox.z).toBeCloseTo(0.04, 5);
  });
});
