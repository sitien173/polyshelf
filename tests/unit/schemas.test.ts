import { describe, expect, it } from "vitest";
import {
  createModelInput,
  createUploadInput,
  downloadQuery,
  listModelsQuery,
  updateModelInput,
} from "@/server/services/schemas";

describe("createModelInput", () => {
  it("accepts a title only", () => {
    expect(createModelInput.parse({ title: "Reindeer" })).toEqual({
      title: "Reindeer",
    });
  });

  it("rejects an empty or too long title", () => {
    expect(createModelInput.safeParse({ title: "" }).success).toBe(false);
    expect(createModelInput.safeParse({ title: "a".repeat(121) }).success).toBe(
      false,
    );
    expect(createModelInput.safeParse({ title: "a".repeat(120) }).success).toBe(
      true,
    );
  });

  it("enforces field length caps", () => {
    const base = { title: "t" };
    expect(
      createModelInput.safeParse({ ...base, description: "a".repeat(2001) })
        .success,
    ).toBe(false);
    expect(
      createModelInput.safeParse({ ...base, prompt: "a".repeat(4001) }).success,
    ).toBe(false);
    expect(
      createModelInput.safeParse({ ...base, notes: "a".repeat(4001) }).success,
    ).toBe(false);
  });

  it("rejects an unknown license or visibility", () => {
    expect(
      createModelInput.safeParse({ title: "t", license: "mit" }).success,
    ).toBe(false);
    expect(
      createModelInput.safeParse({ title: "t", visibility: "private" }).success,
    ).toBe(false);
  });
});

describe("updateModelInput", () => {
  it("accepts a partial update and a null category", () => {
    expect(updateModelInput.parse({ category: null })).toEqual({
      category: null,
    });
    expect(updateModelInput.parse({ title: "New" })).toEqual({ title: "New" });
  });

  it("rejects an empty update", () => {
    expect(updateModelInput.safeParse({}).success).toBe(false);
  });
});

describe("listModelsQuery", () => {
  it("applies defaults", () => {
    expect(listModelsQuery.parse({})).toEqual({ sort: "newest", limit: 24 });
  });

  it("coerces limit and bounds it from 1 to 60", () => {
    expect(listModelsQuery.parse({ limit: "60" }).limit).toBe(60);
    expect(listModelsQuery.safeParse({ limit: 0 }).success).toBe(false);
    expect(listModelsQuery.safeParse({ limit: 61 }).success).toBe(false);
  });

  it("rejects an unknown sort", () => {
    expect(listModelsQuery.safeParse({ sort: "random" }).success).toBe(false);
  });
});

describe("createUploadInput", () => {
  const ok = {
    kind: "glb",
    filename: "a.glb",
    sizeBytes: 10,
    contentType: "model/gltf-binary",
  };

  it("accepts a valid input and an image role", () => {
    expect(createUploadInput.safeParse(ok).success).toBe(true);
    expect(
      createUploadInput.safeParse({
        ...ok,
        kind: "image",
        role: "gallery",
      }).success,
    ).toBe(true);
  });

  it("rejects a bad kind, a zero size, and an empty filename", () => {
    expect(createUploadInput.safeParse({ ...ok, kind: "exe" }).success).toBe(
      false,
    );
    expect(createUploadInput.safeParse({ ...ok, sizeBytes: 0 }).success).toBe(
      false,
    );
    expect(createUploadInput.safeParse({ ...ok, filename: "" }).success).toBe(
      false,
    );
  });
});

describe("downloadQuery", () => {
  it("accepts a file kind and rejects image", () => {
    expect(downloadQuery.parse({ format: "glb" })).toEqual({ format: "glb" });
    expect(downloadQuery.safeParse({ format: "image" }).success).toBe(false);
  });
});
