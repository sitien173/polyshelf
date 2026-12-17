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
import type { Db } from "@/server/db/client";
import {
  category,
  collection as collectionTable,
  kit as kitTable,
  model,
  modelEmbedding,
  modelFile,
  user,
} from "@/server/db/schema";
import { seedDemo } from "@/server/db/seed-demo";
import type { Enqueue } from "@/server/queue/boss";
import {
  createCollection,
  searchCollections,
} from "@/server/services/collections";
import {
  EMBED_DIM,
  EMBED_MODEL,
  resetEmbeddingState,
} from "@/server/services/embeddings";
import { createKit, searchKits } from "@/server/services/kits";
import { createModel, updateModel } from "@/server/services/models";
import { relatedModels, searchModels } from "@/server/services/search";
import type { Actor } from "@/server/services/types";
import { getStorage } from "@/server/storage/s3";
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

/**
 * Wraps a db so that `action` runs once, right before the `gateAt`-th `select` executes.
 * A transaction is not counted.
 * It models a row that changes between the ranking query and the card query.
 */
function racing(db: Db, action: () => Promise<unknown>, gateAt = 2): Db {
  let selects = 0;
  let pending: Promise<unknown> | null = null;
  // biome-ignore lint/suspicious/noExplicitAny: a proxy over a query builder has no static type
  const wrap = (builder: any, gated: boolean): any =>
    new Proxy(builder, {
      get(target, prop) {
        const value = Reflect.get(target, prop, target);
        if (prop === "then") {
          if (!gated) return value.bind(target);
          return (res: unknown, rej: unknown) => {
            pending ??= action();
            return pending.then(() => target.then(res, rej));
          };
        }
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          const out = value.apply(target, args);
          return out && typeof out === "object" ? wrap(out, gated) : out;
        };
      },
    });
  return new Proxy(db, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (prop === "select") {
        return (...args: unknown[]) => {
          selects += 1;
          return wrap(value.apply(target, args), selects >= gateAt);
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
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

  it("matches without accents, with a partial word, and with a typo", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    const cafe = await make({ title: "Café" });
    const drone = await make({ title: "Drone" });
    const quad = await make({ title: "Quadcopter Drone" });
    const first = async (q: string) =>
      (await searchModels(ctx.db, null, { q })).items[0]?.id;
    expect(await first("cafe")).toBe(cafe);
    expect(await first("dron")).toBe(drone);
    expect(await first("quadcoptor")).toBe(quad);
  });

  it("matches accents and partial words in descriptions and tags", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    const accent = await make({
      title: "Espresso corner",
      description: "A quiet Café by the river",
    });
    const prefix = await make({
      title: "Hangar",
      description: "Holds a swarm of hovering robots",
      tags: ["robotics"],
    });
    const ids = async (q: string) =>
      (await searchModels(ctx.db, null, { q })).items.map((i) => i.id);
    expect(await ids("cafe")).toContain(accent);
    expect(await ids("hover")).toContain(prefix);
    expect(await ids("robotic")).toContain(prefix);
  });

  it("ranks tsquery matches by weight before trigram-only matches", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    const typo = await make({ title: "Zepplin" });
    const inDescription = await make({
      title: "Balloon",
      description: "A zeppelin shaped balloon",
    });
    const inTitle = await make({ title: "Zeppelin" });
    const out = await searchModels(ctx.db, null, { q: "zeppelin" });
    expect(out.items.map((i) => i.id)).toEqual([inTitle, inDescription, typo]);
  });

  it("returns an empty page for symbols only", async () => {
    const out = await searchModels(ctx.db, null, { q: "!!! ---" });
    expect(out.items).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns a snippet and highlight ranges that point at the matched words", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    await make({
      title: "Plain statue",
      description: "A \u{1F409} shiny Dragon statue, with a Dragon tail",
    });
    const out = await searchModels(ctx.db, null, { q: "dragon" });
    const hit = out.items[0];
    expect(hit.snippet).toContain("Dragon");
    expect(hit.snippet).not.toContain("\u0002");
    expect(hit.snippet).not.toContain("\u0003");
    expect(hit.highlights.length).toBeGreaterThan(0);
    for (const [start, end] of hit.highlights) {
      expect(hit.snippet?.slice(start, end)).toBe("Dragon");
    }
  });

  it("highlights the unaccented match in the original text", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    await make({ title: "Crème brûlée" });
    const out = await searchModels(ctx.db, null, { q: "brulee" });
    const hit = out.items[0];
    expect(hit.snippet).toBe("Crème brûlée");
    expect(hit.highlights.map(([s, e]) => hit.snippet?.slice(s, e))).toEqual([
      "brûlée",
    ]);
  });

  it("gives no snippet for a trigram-only match", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    const id = await make({ title: "Pterodactyl" });
    const out = await searchModels(ctx.db, null, { q: "pterodactil" });
    const hit = out.items.find((i) => i.id === id);
    expect(hit?.snippet).toBeNull();
    expect(hit?.highlights).toEqual([]);
  });

  it("does not return a trigram match for an excluded word", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    const toy = await make({ title: "Drone Toy" });
    const plain = await make({ title: "Drone Plain" });
    const out = await searchModels(ctx.db, null, {
      q: "drone -toy",
      limit: 50,
    });
    const ids = out.items.map((i) => i.id);
    expect(ids).toContain(plain);
    expect(ids).not.toContain(toy);
  });

  it("does not use typo matching for a quoted phrase", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    const wrong = await make({ title: "Truck Fire" });
    const right = await make({ title: "Fire Truck" });
    const ids = (
      await searchModels(ctx.db, null, { q: '"fire truck"', limit: 50 })
    ).items.map((i) => i.id);
    expect(ids).toContain(right);
    expect(ids).not.toContain(wrong);
  });

  it("returns models without the word for a query with only an exclusion", async () => {
    const [cat] = await ctx.db
      .insert(category)
      .values({ slug: "excl-cat", name: "excl-cat" })
      .returning();
    const plain = await make({ title: "Excl Widget", category: cat.slug });
    const toy = await make({ title: "Excl Toy Widget", category: cat.slug });
    const out = await searchModels(ctx.db, null, {
      q: "-toy",
      category: "excl-cat",
    });
    const ids = out.items.map((i) => i.id);
    expect(ids).toContain(plain);
    expect(ids).not.toContain(toy);
    expect(out.items.every((i) => i.snippet === null)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("treats OR as alternation, not as a required word", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    const castle = await make({ title: "Moatcastle" });
    const drone = await make({ title: "Hoverdrone" });
    const robot = await make({ title: "Plainrobot" });
    for (const q of ["moatcastle OR hoverdron", "moatcastle or hoverdron"]) {
      const ids = (await searchModels(ctx.db, null, { q })).items.map(
        (i) => i.id,
      );
      expect(ids).toContain(castle);
      expect(ids).toContain(drone);
      expect(ids).not.toContain(robot);
    }
  });

  it("never marks an excluded word in the snippet", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    const id = await make({ title: "Droneexcl toy truck" });
    const out = await searchModels(ctx.db, null, {
      q: 'droneexcl -"toy car"',
    });
    const hit = out.items.find((i) => i.id === id);
    expect(hit?.snippet).toBe("Droneexcl toy truck");
    expect(hit?.highlights).toEqual([[0, 9]]);
  });

  it("finds a word with accents from composed and decomposed input", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    const id = await make({ title: "R\u00e9sum\u00e9 Template" });
    for (const q of ["r\u00e9sum\u00e9", "re\u0301sume\u0301"]) {
      const out = await searchModels(ctx.db, null, { q });
      expect(out.items[0]?.id).toBe(id);
      expect(out.items[0]?.highlights).toEqual([[0, 6]]);
    }
  });

  it("drops a model that turns hidden or unlisted between the ranking and the load", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    const hidden = await make({ title: "Raceviz Hidden" });
    const unlisted = await make({ title: "Raceviz Unlisted" });
    const kept = await make({ title: "Raceviz Kept" });
    // The ranking runs in a transaction, so the first counted select is the card load.
    const raced = racing(
      ctx.db,
      async () => {
        await ctx.db
          .update(model)
          .set({ status: "hidden" })
          .where(eq(model.id, hidden));
        await ctx.db
          .update(model)
          .set({ visibility: "unlisted" })
          .where(eq(model.id, unlisted));
      },
      1,
    );
    const out = await searchModels(raced, null, { q: "raceviz" });
    expect(out.items.map((i) => i.id)).toEqual([kept]);
  });

  it("returns an empty page without a Voyage call for a query of combining marks", async () => {
    const out = await searchModels(ctx.db, null, { q: "\u0301\u0301" });
    expect(out.items).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns an empty page for an empty or blank query", async () => {
    for (const q of ["", "   "]) {
      const out = await searchModels(ctx.db, null, { q });
      expect(out.items).toEqual([]);
      expect(out.nextCursor).toBeNull();
    }
    expect(fetchMock).not.toHaveBeenCalled();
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

describe("searchKits", () => {
  const enqueue = vi.fn<Enqueue>(async () => {});
  const deps = { enqueue };

  it("finds a kit by the title of a public member", async () => {
    const member = await make({ title: "Gargoyle Statue" });
    const kit = await createKit(
      ctx.db,
      actor,
      { title: "Castle Pack", models: [member] },
      deps,
    );
    const out = await searchKits(ctx.db, getStorage(), null, { q: "gargoyle" });
    expect(out.items.map((i) => i.id)).toEqual([kit.id]);
    expect(out.items[0].snippet).toBe("Gargoyle Statue");
    expect(out.items[0].highlights).toEqual([[0, 8]]);
  });

  it("never shows the title of a member that visitors cannot see", async () => {
    const unlisted = await make({
      title: "Wyvernhoard unlisted",
      visibility: "unlisted",
    });
    const draft = await make({ title: "Wyvernhoard draft", status: "draft" });
    await createKit(
      ctx.db,
      actor,
      { title: "Dragon Pack", models: [unlisted, draft] },
      deps,
    );
    for (const viewer of [null, actor]) {
      const out = await searchKits(ctx.db, getStorage(), viewer, {
        q: "wyvernhoard",
      });
      expect(out.items).toEqual([]);
    }
  });

  it("follows a title change of a member", async () => {
    const member = await make({ title: "Oldname Sculpture" });
    const kit = await createKit(
      ctx.db,
      actor,
      { title: "Sculpture Set", models: [member] },
      deps,
    );
    await updateModel(
      ctx.db,
      actor,
      member,
      { title: "Newname Sculpture" },
      deps,
    );
    const find = async (q: string) =>
      (await searchKits(ctx.db, getStorage(), null, { q })).items.map(
        (i) => i.id,
      );
    expect(await find("newname")).toEqual([kit.id]);
    expect(await find("oldname")).toEqual([]);
  });

  it("drops a kit that turns private between the ranking and the card query", async () => {
    const member = await make({ title: "Racegarg Statue" });
    const kit = await createKit(
      ctx.db,
      actor,
      { title: "Racekit Pack", models: [member] },
      deps,
    );
    const raced = racing(ctx.db, () =>
      ctx.db
        .update(kitTable)
        .set({ visibility: "unlisted" })
        .where(eq(kitTable.id, kit.id)),
    );
    const out = await searchKits(raced, getStorage(), null, { q: "racekit" });
    expect(out.items).toEqual([]);
  });

  it("drops a kit that is deleted between the ranking and the card query", async () => {
    const kit = await createKit(ctx.db, actor, { title: "Racedel Pack" }, deps);
    const raced = racing(ctx.db, () =>
      ctx.db
        .update(kitTable)
        .set({ deletedAt: new Date() })
        .where(eq(kitTable.id, kit.id)),
    );
    const out = await searchKits(raced, getStorage(), null, { q: "racedel" });
    expect(out.items).toEqual([]);
  });

  it("returns an empty page for an empty query", async () => {
    const out = await searchKits(ctx.db, getStorage(), null, { q: "" });
    expect(out).toEqual({ items: [], nextCursor: null });
  });

  it("lists only public kits, even for the owner", async () => {
    await createKit(
      ctx.db,
      actor,
      { title: "Unlistedkit Pack", visibility: "unlisted" },
      deps,
    );
    const out = await searchKits(ctx.db, getStorage(), actor, {
      q: "unlistedkit",
    });
    expect(out.items).toEqual([]);
  });
});

describe("searchCollections", () => {
  it("returns only public collections, even for the owner", async () => {
    const pub = await createCollection(ctx.db, actor, {
      name: "Voxel Public",
      visibility: "public",
    });
    await createCollection(ctx.db, actor, {
      name: "Voxel Unlisted",
      visibility: "unlisted",
    });
    await createCollection(ctx.db, actor, {
      name: "Voxel Private",
      visibility: "private",
    });
    for (const viewer of [null, actor, admin]) {
      const out = await searchCollections(ctx.db, getStorage(), viewer, {
        q: "voxel",
      });
      expect(out.items.map((i) => i.id)).toEqual([pub.id]);
    }
  });

  it("drops a collection that turns private between the ranking and the card query", async () => {
    const c = await createCollection(ctx.db, actor, {
      name: "Racecol Public",
      visibility: "public",
    });
    const raced = racing(ctx.db, () =>
      ctx.db
        .update(collectionTable)
        .set({ visibility: "private" })
        .where(eq(collectionTable.id, c.id)),
    );
    const out = await searchCollections(raced, getStorage(), null, {
      q: "racecol",
    });
    expect(out.items).toEqual([]);
  });

  it("returns an empty page for an empty query", async () => {
    const out = await searchCollections(ctx.db, getStorage(), null, {
      q: "  ",
    });
    expect(out).toEqual({ items: [], nextCursor: null });
  });

  it("returns a snippet with highlight ranges", async () => {
    await createCollection(ctx.db, actor, {
      name: "Plain",
      description: "Meshes for the Cantina scene",
      visibility: "public",
    });
    const out = await searchCollections(ctx.db, getStorage(), null, {
      q: "cantina",
    });
    const hit = out.items[0];
    expect(hit.snippet).toBe("Meshes for the Cantina scene");
    expect(hit.highlights).toEqual([[15, 22]]);
  });
});
