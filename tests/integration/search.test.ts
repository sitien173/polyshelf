import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  category,
  model,
  modelEmbedding,
  modelFile,
  user,
} from "@/server/db/schema";
import { seedDemo } from "@/server/db/seed-demo";
import {
  EMBED_DIM,
  EMBED_MODEL,
  resetEmbeddingState,
} from "@/server/services/embeddings";
import { createModel } from "@/server/services/models";
import { relatedModels, searchModels } from "@/server/services/search";
import type { Actor } from "@/server/services/types";
import { createTestUser } from "./helpers/auth";
import { setupTestDb } from "./helpers/db";

const ctx = setupTestDb();
const fetchMock = vi.fn<typeof fetch>();
const KEY = "fake-voyage-key-for-tests";

const vec = (seed: number, strength = 1) =>
  Array.from({ length: EMBED_DIM }, (_, i) =>
    i === seed ? strength : i === seed + 1 ? 1 - strength : 0,
  );

function queryVector(v: number[]) {
  fetchMock.mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          data: [{ object: "embedding", embedding: v, index: 0 }],
        }),
        { status: 200 },
      ),
  );
}

let owner: typeof user.$inferSelect;
let actor: Actor;
let admin: Actor;

beforeAll(async () => {
  owner = await createTestUser(ctx.db, { name: "Olive" });
  actor = {
    userId: owner.id,
    role: "user",
    apiKeyId: null,
    permission: "read+write",
    channel: "web",
  };
  const a = await createTestUser(ctx.db, { role: "admin" });
  admin = { ...actor, userId: a.id, role: "admin" };
});

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("VOYAGE_API_KEY", KEY);
  fetchMock.mockReset();
  resetEmbeddingState();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

type Make = {
  title: string;
  description?: string;
  tags?: string[];
  category?: string;
  status?: "ready" | "draft" | "hidden";
  visibility?: "public" | "unlisted";
  deleted?: boolean;
  embedding?: number[];
  downloads?: number;
};

async function make(input: Make) {
  const created = await createModel(ctx.db, actor, {
    title: input.title,
    description: input.description,
    tags: input.tags,
    category: input.category,
    visibility: input.visibility,
  });
  await ctx.db
    .update(model)
    .set({
      status: input.status ?? "ready",
      deletedAt: input.deleted ? new Date() : null,
      downloadCount: input.downloads ?? 0,
    })
    .where(eq(model.id, created.id));
  if (input.embedding) {
    await ctx.db.insert(modelEmbedding).values({
      modelId: created.id,
      embedding: input.embedding,
      embedModel: EMBED_MODEL,
      contentHash: "h",
    });
  }
  return created.id;
}

/** Inserts many ready models and embeddings at once. */
async function bulk(
  count: number,
  prefix: string,
  categoryName: string,
  embedding: (i: number) => number[] | null,
) {
  const [cat] = await ctx.db
    .insert(category)
    .values({ slug: categoryName, name: categoryName })
    .onConflictDoNothing()
    .returning();
  const categoryId =
    cat?.id ??
    (
      await ctx.db
        .select()
        .from(category)
        .where(eq(category.slug, categoryName))
    )[0].id;
  const rows = Array.from({ length: count }, (_, i) => ({
    id: randomUUID(),
    slug: `${prefix}-${i}-${randomUUID().slice(0, 6)}`,
    ownerId: owner.id,
    categoryId,
    title: `${prefix} ${i}`,
    status: "ready" as const,
  }));
  await ctx.db.insert(model).values(rows);
  const embeds = rows.flatMap((r, i) => {
    const e = embedding(i);
    return e
      ? [
          {
            modelId: r.id,
            embedding: e,
            embedModel: EMBED_MODEL,
            contentHash: "h",
          },
        ]
      : [];
  });
  if (embeds.length) await ctx.db.insert(modelEmbedding).values(embeds);
  return rows.map((r) => r.id);
}

describe("searchModels", () => {
  it("returns the reindeer first in hybrid mode when the query vector matches", async () => {
    const reindeer = await make({
      title: "Cute Reindeer with Red Scarf",
      description: "A festive animal wearing a warm scarf",
      tags: ["festive", "animal"],
      embedding: vec(10),
    });
    await make({ title: "Office Chair", embedding: vec(200) });
    await make({ title: "Sports Car", embedding: vec(400) });
    queryVector(vec(10));

    const out = await searchModels(ctx.db, null, { q: "christmas deer" });
    expect(out.mode).toBe("hybrid");
    expect(out.items[0].id).toBe(reindeer);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns lexical results when the key is missing", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    const reindeer = await make({ title: "Cute Reindeer with Red Scarf" });
    const out = await searchModels(ctx.db, null, { q: "reindeer" });
    expect(out.mode).toBe("lexical");
    expect(out.items.map((i) => i.id)).toContain(reindeer);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back to lexical when Voyage AI fails", async () => {
    fetchMock.mockResolvedValue(new Response("no", { status: 503 }));
    const out = await searchModels(ctx.db, null, { q: "reindeer" });
    expect(out.mode).toBe("lexical");
    expect(out.items.length).toBeGreaterThan(0);
  });

  it("finds a typo through title similarity", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    const id = await make({ title: "Reindeer" });
    const out = await searchModels(ctx.db, null, { q: "reindeers" });
    expect(out.items.map((i) => i.id)).toContain(id);
  });

  it("never returns hidden, unlisted, draft, or deleted models to an anonymous viewer", async () => {
    const e = vec(30);
    const ok = await make({ title: "Zebra visible", embedding: e });
    const hidden = await make({
      title: "Zebra hidden",
      status: "hidden",
      embedding: e,
    });
    const unlisted = await make({
      title: "Zebra unlisted",
      visibility: "unlisted",
      embedding: e,
    });
    const draft = await make({
      title: "Zebra draft",
      status: "draft",
      embedding: e,
    });
    const deleted = await make({
      title: "Zebra deleted",
      deleted: true,
      embedding: e,
    });

    for (const key of [KEY, ""]) {
      vi.stubEnv("VOYAGE_API_KEY", key);
      resetEmbeddingState();
      queryVector(e);
      const out = await searchModels(ctx.db, null, { q: "zebra" });
      const ids = out.items.map((i) => i.id);
      expect(ids).toContain(ok);
      for (const bad of [hidden, unlisted, draft, deleted]) {
        expect(ids).not.toContain(bad);
      }
    }
  });

  it("lets an admin see hidden models but not deleted ones", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    const hidden = await make({ title: "Quokka hidden", status: "hidden" });
    const deleted = await make({ title: "Quokka deleted", deleted: true });
    const ids = (await searchModels(ctx.db, admin, { q: "quokka" })).items.map(
      (i) => i.id,
    );
    expect(ids).toContain(hidden);
    expect(ids).not.toContain(deleted);
  });

  it("applies the category filter before the candidate limit, in vector search", async () => {
    // 55 closer models in category "other-cat" would fill the top 50 of an unfiltered search.
    await bulk(55, "Near", "other-cat", () => vec(50));
    const [target] = await bulk(1, "Far", "wanted-cat", () => vec(50, 0.5));
    queryVector(vec(50));
    const out = await searchModels(ctx.db, null, {
      q: "unmatched words here",
      category: "wanted-cat",
    });
    expect(out.mode).toBe("hybrid");
    expect(out.items.map((i) => i.id)).toEqual([target]);
  });

  it("applies the category filter before the candidate limit, in lexical search", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    await bulk(55, "Gizmo", "gizmo-a", () => null);
    const [target] = await bulk(1, "Gizmo", "gizmo-b", () => null);
    const out = await searchModels(ctx.db, null, {
      q: "gizmo",
      category: "gizmo-b",
      limit: 50,
    });
    expect(out.items.map((i) => i.id)).toEqual([target]);
  });

  it("returns nothing for an unknown category", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    const out = await searchModels(ctx.db, null, {
      q: "chair",
      category: "nope",
    });
    expect(out.items).toEqual([]);
  });

  it("requires every tag in the tags filter", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    const both = await make({ title: "Lamp both", tags: ["glow", "desk"] });
    await make({ title: "Lamp one", tags: ["glow"] });
    const out = await searchModels(ctx.db, null, {
      q: "lamp",
      tags: ["Glow", "desk"],
    });
    expect(out.items.map((i) => i.id)).toEqual([both]);
  });

  it("pages through results with a cursor and no repeats", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    const ids = [] as string[];
    for (let i = 0; i < 5; i++) ids.push(await make({ title: `Pagepal ${i}` }));
    const first = await searchModels(ctx.db, null, { q: "pagepal", limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await searchModels(ctx.db, null, {
      q: "pagepal",
      limit: 2,
      cursor: first.nextCursor ?? undefined,
    });
    const third = await searchModels(ctx.db, null, {
      q: "pagepal",
      limit: 2,
      cursor: second.nextCursor ?? undefined,
    });
    const seen = [...first.items, ...second.items, ...third.items].map(
      (i) => i.id,
    );
    expect(new Set(seen).size).toBe(5);
    expect(third.nextCursor).toBeNull();
    expect(seen.sort()).toEqual([...ids].sort());
  });

  it("rejects a bad cursor and returns nothing for an empty query", async () => {
    await expect(
      searchModels(ctx.db, null, { q: "x", cursor: "!!!" }),
    ).rejects.toMatchObject({ code: "invalid_input" });
    expect((await searchModels(ctx.db, null, { q: "   " })).items).toEqual([]);
  });
});

describe("relatedModels", () => {
  it("orders by cosine distance and skips the model itself and invisible models", async () => {
    const base = await make({ title: "Rel base", embedding: vec(70) });
    const close = await make({ title: "Rel close", embedding: vec(70, 0.9) });
    const far = await make({ title: "Rel far", embedding: vec(70, 0.3) });
    const hidden = await make({
      title: "Rel hidden",
      status: "hidden",
      embedding: vec(70),
    });
    const out = await relatedModels(ctx.db, null, base, 2);
    expect(out.map((i) => i.id)).toEqual([close, far]);
    expect(out.map((i) => i.id)).not.toContain(hidden);
  });

  it("falls back to the same category by downloads without an embedding", async () => {
    const base = await make({ title: "Fall base", category: "fallcat" });
    const low = await make({
      title: "Fall low",
      category: "fallcat",
      downloads: 1,
    });
    const high = await make({
      title: "Fall high",
      category: "fallcat",
      downloads: 9,
    });
    await make({ title: "Fall other", category: "elsewhere", downloads: 99 });
    const out = await relatedModels(ctx.db, null, base, 5);
    expect(out.map((i) => i.id)).toEqual([high, low]);
  });

  it("throws not_found for a model the viewer cannot see", async () => {
    const draft = await make({ title: "Rel draft", status: "draft" });
    await expect(relatedModels(ctx.db, null, draft, 3)).rejects.toMatchObject({
      code: "not_found",
    });
  });
});

describe("seedDemo", () => {
  it("creates 6 public ready demo models once and finds the reindeer", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    await seedDemo(ctx.db);
    await seedDemo(ctx.db);
    const [demo] = await ctx.db
      .select()
      .from(user)
      .where(eq(user.email, "demo@example.invalid"));
    const rows = await ctx.db
      .select()
      .from(model)
      .where(eq(model.ownerId, demo.id));
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      expect(row.status).toBe("ready");
      expect(row.visibility).toBe("public");
      expect(row.stats.triangleCount).toBeGreaterThan(0);
      const files = await ctx.db
        .select()
        .from(modelFile)
        .where(
          and(eq(modelFile.modelId, row.id), eq(modelFile.status, "ready")),
        );
      expect(files).toHaveLength(1);
      expect(files[0].storageKey).toMatch(/^models\//);
    }
    const reindeer = rows.find(
      (r) => r.title === "Cute Reindeer with Red Scarf",
    );
    expect(reindeer?.prompt).not.toBe("");
    const out = await searchModels(ctx.db, null, { q: "reindeer" });
    expect(out.items.map((i) => i.id)).toContain(reindeer?.id);
  });
});
