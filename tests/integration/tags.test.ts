import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { model, modelTag, tag, user } from "@/server/db/schema";
import { AppError } from "@/server/services/errors";
import {
  getTagBySlug,
  listTags,
  normalizeTags,
  setModelTags,
} from "@/server/services/tags";
import { setupTestDb } from "./helpers/db";

const ctx = setupTestDb();

async function code(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
  return null;
}

describe("normalizeTags", () => {
  it("trims, slugs, and dedupes by slug keeping the first name", () => {
    expect(normalizeTags([" Low Poly ", "low-poly", "Sci-Fi"])).toEqual([
      { slug: "low-poly", name: "Low Poly" },
      { slug: "sci-fi", name: "Sci-Fi" },
    ]);
  });

  it("skips blank entries", () => {
    expect(normalizeTags(["", "  ", "a"])).toEqual([{ slug: "a", name: "a" }]);
  });

  it("throws invalid_input for more than 20 tags", () => {
    const many = Array.from({ length: 21 }, (_, i) => `tag${i}`);
    expect(() => normalizeTags(many)).toThrow(AppError);
    expect(normalizeTags(many.slice(0, 20))).toHaveLength(20);
  });

  it("throws invalid_input for a tag longer than 40 characters", () => {
    expect(() => normalizeTags(["a".repeat(41)])).toThrow(AppError);
    expect(normalizeTags(["a".repeat(40)])).toHaveLength(1);
  });
});

describe("setModelTags and listTags", () => {
  let modelId = "";
  let otherId = "";

  beforeAll(async () => {
    await ctx.db
      .insert(user)
      .values({ id: "u1", name: "U", email: "u@example.test" });
    const rows = await ctx.db
      .insert(model)
      .values([
        {
          slug: "m1",
          ownerId: "u1",
          title: "One",
          status: "ready",
          visibility: "public",
        },
        {
          slug: "m2",
          ownerId: "u1",
          title: "Two",
          status: "ready",
          visibility: "public",
        },
      ])
      .returning({ id: model.id });
    modelId = rows[0].id;
    otherId = rows[1].id;
  });

  it("links tags and updates tags_text", async () => {
    await setModelTags(ctx.db, modelId, ["Low Poly", "Sci-Fi"]);
    const [row] = await ctx.db
      .select()
      .from(model)
      .where(eq(model.id, modelId));
    expect(row.tagsText).toBe("Low Poly Sci-Fi");
    expect(
      await ctx.db.select().from(modelTag).where(eq(modelTag.modelId, modelId)),
    ).toHaveLength(2);
  });

  it("replaces the tag set and reuses existing tag rows", async () => {
    await setModelTags(ctx.db, modelId, ["sci fi", "Robot"]);
    const [row] = await ctx.db
      .select()
      .from(model)
      .where(eq(model.id, modelId));
    expect(row.tagsText).toBe("sci fi Robot");
    const links = await ctx.db
      .select()
      .from(modelTag)
      .where(eq(modelTag.modelId, modelId));
    expect(links).toHaveLength(2);
    const sciFi = await ctx.db.select().from(tag).where(eq(tag.slug, "sci-fi"));
    expect(sciFi).toHaveLength(1);
  });

  it("indexes tags_text into search_tsv", async () => {
    const [row] = await ctx.db
      .select()
      .from(model)
      .where(eq(model.id, modelId));
    expect(row.searchTsv).toContain("'robot'");
  });

  it("clears tags with an empty list", async () => {
    await setModelTags(ctx.db, otherId, ["temp"]);
    await setModelTags(ctx.db, otherId, []);
    const [row] = await ctx.db
      .select()
      .from(model)
      .where(eq(model.id, otherId));
    expect(row.tagsText).toBe("");
    expect(
      await ctx.db.select().from(modelTag).where(eq(modelTag.modelId, otherId)),
    ).toHaveLength(0);
  });

  it("throws not_found for an unknown model", async () => {
    expect(
      await code(
        setModelTags(ctx.db, "00000000-0000-4000-8000-000000000000", ["a"]),
      ),
    ).toBe("not_found");
  });

  it("lists tags by public ready model count with a limit", async () => {
    await setModelTags(ctx.db, otherId, ["robot"]);
    const all = await listTags(ctx.db, { limit: 10 });
    expect(all[0]).toMatchObject({ slug: "robot", modelCount: 2 });
    expect(all.map((t) => t.slug)).toEqual(["robot", "sci-fi"]);
    expect(await listTags(ctx.db, { limit: 1 })).toHaveLength(1);
  });

  it("leaves tags without public ready models out of the list", async () => {
    await ctx.db
      .update(model)
      .set({ visibility: "unlisted" })
      .where(eq(model.id, otherId));
    const all = await listTags(ctx.db, { limit: 10 });
    expect(all.find((t) => t.slug === "robot")?.modelCount).toBe(1);
  });

  it("finds a tag by slug only while a public ready model uses it", async () => {
    expect(await getTagBySlug(ctx.db, "robot")).toMatchObject({
      slug: "robot",
      name: "Robot",
    });
    expect(await code(getTagBySlug(ctx.db, "no-such-tag"))).toBe("not_found");
    await ctx.db
      .update(model)
      .set({ visibility: "unlisted" })
      .where(eq(model.id, modelId));
    expect(await code(getTagBySlug(ctx.db, "robot"))).toBe("not_found");
  });
});
