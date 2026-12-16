import { describe, expect, it } from "vitest";
import { sniffFile } from "@/worker/files/sniff";

const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
const fbx = Buffer.concat([
  Buffer.from("Kaydara FBX Binary  \0"),
  Buffer.from([0x1a, 0x00, 0xe8, 0x1c, 0, 0]),
]);

describe("sniffFile", () => {
  it("accepts a zip and a usdz with a zip header", () => {
    expect(sniffFile("zip", "a.zip", zip).ok).toBe(true);
    expect(sniffFile("usdz", "a.usdz", zip).ok).toBe(true);
  });

  it("rejects a zip kind with a non-zip header", () => {
    const result = sniffFile("zip", "a.zip", Buffer.from("hello world"));
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/zip/i);
  });

  it("rejects a wrong extension", () => {
    const result = sniffFile("zip", "a.txt", zip);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/extension/i);
  });

  it("accepts a binary FBX and rejects ascii FBX", () => {
    expect(sniffFile("fbx", "a.fbx", fbx).ok).toBe(true);
    expect(
      sniffFile("fbx", "a.fbx", Buffer.from("; FBX 7.4.0 project file")).ok,
    ).toBe(false);
  });

  it("accepts ascii and binary STL", () => {
    expect(
      sniffFile("stl", "a.stl", Buffer.from("solid cube\nfacet normal 0 0 1\n"))
        .ok,
    ).toBe(true);
    const binary = Buffer.alloc(134);
    binary.writeUInt32LE(1, 80);
    expect(sniffFile("stl", "a.stl", binary).ok).toBe(true);
  });

  it("rejects a binary STL whose length does not match its triangle count", () => {
    const head = Buffer.alloc(134);
    head.writeUInt32LE(1, 80);
    expect(sniffFile("stl", "a.stl", head, 134).ok).toBe(true);
    expect(sniffFile("stl", "a.stl", head, 135).ok).toBe(false);
    expect(sniffFile("stl", "a.stl", head, 133).ok).toBe(false);
    const huge = Buffer.alloc(512);
    huge.writeUInt32LE(1_000_000, 80);
    expect(sniffFile("stl", "a.stl", huge, 4096).ok).toBe(false);
  });

  it("rejects an STL that is too short", () => {
    expect(sniffFile("stl", "a.stl", Buffer.from([1, 2, 3])).ok).toBe(false);
  });

  it("accepts an OBJ text file and rejects binary content", () => {
    expect(
      sniffFile("obj", "a.obj", Buffer.from("v 0 0 0\nv 1 0 0\n")).ok,
    ).toBe(true);
    const result = sniffFile(
      "obj",
      "a.obj",
      Buffer.from([0, 1, 2, 3, 0xff, 0]),
    );
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/text/i);
  });

  it("checks the GLB magic", () => {
    expect(sniffFile("glb", "a.glb", Buffer.from("glTF\x02\0\0\0")).ok).toBe(
      true,
    );
    expect(sniffFile("glb", "a.glb", Buffer.from("nope")).ok).toBe(false);
  });
});
