import {
  and,
  asc,
  cosineDistance,
  desc,
  eq,
  exists,
  inArray,
  isNull,
  ne,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { Db } from "../db/client";
import {
  category,
  model,
  modelEmbedding,
  modelMedia,
  modelTag,
  tag,
  user,
} from "../db/schema";
import { errorSummary, logger } from "../observability/logger";
import { metrics } from "../observability/metrics";
import { getStorage } from "../storage/s3";
import { EMBED_MODEL, getQueryEmbedding } from "./embeddings";
import { loadVisibleModel, type ModelCard } from "./models";
import {
  decodeSearchOffset,
  encodeSearchOffset,
  type Highlighted,
  headlineOf,
  type ParsedSearch,
  parseSearchQuery,
  pickHighlight,
  rankOf,
  SEARCH_CANDIDATES,
  searchPageLimit,
  tsqueryOf,
} from "./search-query";
import { toSlug } from "./slug";
import type { Actor } from "./types";

export type SearchQuery = {
  q: string;
  category?: string;
  tags?: string[];
  limit?: number;
  cursor?: string;
};

const CANDIDATES = SEARCH_CANDIDATES;
const MAX_RELATED = 24;
const GET_URL_SECONDS = 300;
// Lower than the Postgres default of 0.6, so one wrong letter in a long word still matches.
const WORD_SIMILARITY_MIN = 0.5;

/** Reciprocal Rank Fusion. An id scores the sum of 1 / (k + rank) over the lists. */
export function rrfMerge(lists: string[][], k = 60): string[] {
  const scores = new Map<string, number>();
  for (const list of lists) {
    list.forEach((id, index) => {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + index + 1));
    });
  }
  // The sort is stable, so equal scores keep the order of first appearance.
  return [...scores].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

/** The listModels rules for a viewer who is not browsing their own models. */
function visibleConditions(viewer: Actor | null): SQL[] {
  return [
    isNull(model.deletedAt),
    viewer?.role === "admin"
      ? inArray(model.status, ["ready", "hidden"])
      : eq(model.status, "ready"),
    eq(model.visibility, "public"),
  ];
}

/** Returns the filter conditions, or `null` when the category does not exist. */
async function filterConditions(
  db: Db,
  viewer: Actor | null,
  filters: { category?: string; tags?: string[] },
): Promise<SQL[] | null> {
  const conditions = visibleConditions(viewer);
  if (filters.category) {
    const [cat] = await db
      .select()
      .from(category)
      .where(eq(category.slug, filters.category));
    const targetId = cat?.mergedIntoId ?? cat?.id;
    if (!targetId) return null;
    conditions.push(eq(model.categoryId, targetId));
  }
  for (const raw of filters.tags ?? []) {
    const slug = toSlug(raw);
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(modelTag)
          .innerJoin(tag, eq(tag.id, modelTag.tagId))
          .where(and(eq(modelTag.modelId, model.id), eq(tag.slug, slug))),
      ),
    );
  }
  return conditions;
}

/**
 * Rows that the tsquery matches come first, by `ts_rank_cd`. Rows that only the
 * trigram match finds follow, by similarity. The trigram match needs 3 or more characters.
 */
async function lexicalCandidates(
  db: Db,
  conditions: SQL[],
  parsed: ParsedSearch & { tsquery: string },
): Promise<string[]> {
  const tsquery = tsqueryOf(parsed.tsquery);
  const tsMatch = sql`${model.searchTsv} @@ ${tsquery}`;
  // The expressions repeat the index expressions, so the trigram indexes apply.
  const fields = [model.title, model.tagsText, model.description];
  const text = parsed.trigramText;
  const unaccented = (value: unknown) => sql`polyshelf_unaccent(${value})`;
  // A typo match skips rows that hold an excluded term. A phrase or OR gives no trigram text.
  const excluded = parsed.excludedQuery
    ? sql`not (${model.searchTsv} @@ ${tsqueryOf(parsed.excludedQuery)})`
    : undefined;
  const trigramMatch = text
    ? and(
        or(...fields.map((f) => sql`${unaccented(text)} <% ${unaccented(f)}`)),
        excluded,
      )
    : undefined;
  const similarity = text
    ? sql`greatest(${sql.join(
        fields.map(
          (f) => sql`word_similarity(${unaccented(text)}, ${unaccented(f)})`,
        ),
        sql`, `,
      )})`
    : sql`0::real`;
  const rows = await db.transaction(async (tx) => {
    // The value is a constant, so `SET LOCAL` takes no bound parameter.
    await tx.execute(
      sql.raw(
        `SET LOCAL pg_trgm.word_similarity_threshold = ${WORD_SIMILARITY_MIN}`,
      ),
    );
    return tx
      .select({ id: model.id })
      .from(model)
      .where(and(...conditions, or(tsMatch, trigramMatch)))
      .orderBy(
        desc(tsMatch),
        desc(rankOf(model.searchTsv, parsed.tsquery)),
        desc(similarity),
        asc(model.id),
      )
      .limit(CANDIDATES);
  });
  return rows.map((r) => r.id);
}

/** The first of title, description, and tags that holds a match, for each id. */
async function loadHighlights(
  db: Db,
  conditions: SQL[],
  ids: string[],
  tsquery: string | null,
): Promise<Map<string, Highlighted>> {
  // An exclusion-only query has no word to mark.
  if (ids.length === 0 || !tsquery) return new Map();
  const rows = await db
    .select({
      id: model.id,
      texts: sql<
        (string | null)[]
      >`array[${headlineOf(model.title, tsquery)}, ${headlineOf(model.description, tsquery)}, ${headlineOf(model.tagsText, tsquery)}]`,
    })
    .from(model)
    .where(and(inArray(model.id, ids), ...conditions));
  return new Map(rows.map((r) => [r.id, pickHighlight(r.texts)]));
}

/**
 * Orders by cosine distance. The filters sit in the same query as the limit,
 * and the iterative scan keeps the HNSW index from running out of matches.
 */
async function vectorCandidates(
  db: Db,
  conditions: SQL[],
  vector: number[],
  limit: number,
): Promise<string[]> {
  const distance = cosineDistance(
    modelEmbedding.embedding,
    vector,
  ) as SQL<number>;
  const rows = await db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL hnsw.iterative_scan = relaxed_order`);
    return tx
      .select({ id: model.id, distance })
      .from(modelEmbedding)
      .innerJoin(model, eq(model.id, modelEmbedding.modelId))
      .where(and(...conditions, eq(modelEmbedding.embedModel, EMBED_MODEL)))
      .orderBy(distance)
      .limit(limit);
  });
  // relaxed_order can return rows slightly out of order.
  return rows.sort((a, b) => a.distance - b.distance).map((r) => r.id);
}

function basename(key: string): string {
  return key.slice(key.lastIndexOf("/") + 1);
}

/** Builds cards for the ids and keeps the order of the ids. */
async function loadCards(
  db: Db,
  conditions: SQL[],
  ids: string[],
): Promise<ModelCard[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({
      id: model.id,
      slug: model.slug,
      title: model.title,
      downloadCount: model.downloadCount,
      ownerName: user.name,
      categorySlug: category.slug,
      categoryName: category.name,
      thumbnailKey: modelMedia.storageKey,
    })
    .from(model)
    .innerJoin(user, eq(user.id, model.ownerId))
    .leftJoin(category, eq(category.id, model.categoryId))
    .leftJoin(
      modelMedia,
      and(
        eq(modelMedia.id, model.thumbnailMediaId),
        eq(modelMedia.status, "ready"),
      ),
    )
    // The conditions repeat the ranking rules, so a model that changed since then drops out.
    .where(and(inArray(model.id, ids), ...conditions));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const storage = getStorage();
  const cards: ModelCard[] = [];
  for (const id of ids) {
    const r = byId.get(id);
    if (!r) continue;
    cards.push({
      id: r.id,
      slug: r.slug,
      title: r.title,
      thumbnailUrl: r.thumbnailKey
        ? await storage.presignGet(
            r.thumbnailKey,
            basename(r.thumbnailKey),
            GET_URL_SECONDS,
          )
        : null,
      category:
        r.categorySlug && r.categoryName
          ? { slug: r.categorySlug, name: r.categoryName }
          : null,
      ownerName: r.ownerName,
      downloadCount: r.downloadCount,
    });
  }
  return cards;
}

/**
 * Hybrid search. The lexical and vector lists merge with RRF. Without a query
 * vector the result is the lexical list and the mode is `lexical`. The route
 * layer applies the anonymous rate limit.
 */
export async function searchModels(
  db: Db,
  viewer: Actor | null,
  query: SearchQuery,
): Promise<SearchResult> {
  const end = metrics.searchDuration.startTimer({ kind: "models" });
  try {
    return await runSearchModels(db, viewer, query);
  } finally {
    end();
  }
}

type SearchResult = {
  mode: "hybrid" | "lexical";
  items: (ModelCard & Highlighted)[];
  nextCursor: string | null;
};

async function runSearchModels(
  db: Db,
  viewer: Actor | null,
  query: SearchQuery,
): Promise<SearchResult> {
  const offset = query.cursor ? decodeSearchOffset(query.cursor) : 0;
  const limit = searchPageLimit(query.limit);
  const q = query.q.trim();
  const parsed = parseSearchQuery(q);
  const conditions = await filterConditions(db, viewer, query);
  // A query with no usable word gives an empty page, and no Voyage AI call.
  if (!q || !conditions || !parsed.tsquery)
    return { mode: "lexical", items: [], nextCursor: null };
  const tsquery = parsed.tsquery;

  // A query with only exclusions has no meaning to embed, and vectors cannot honor an exclusion.
  const vector = parsed.headlineQuery ? await getQueryEmbedding(q) : null;
  const [lexical, semantic] = await Promise.all([
    lexicalCandidates(db, conditions, { ...parsed, tsquery }),
    vector
      ? vectorCandidates(db, conditions, vector, CANDIDATES).catch(
          (error: unknown) => {
            logger.error({ err: errorSummary(error) }, "vector search failed");
            return null;
          },
        )
      : null,
  ]);

  const merged = semantic ? rrfMerge([semantic, lexical]) : lexical;
  const pageIds = merged.slice(offset, offset + limit);
  const [cards, highlights] = await Promise.all([
    loadCards(db, visibleConditions(viewer), pageIds),
    loadHighlights(
      db,
      visibleConditions(viewer),
      pageIds,
      parsed.headlineQuery,
    ),
  ]);
  const items = cards.map((card) => ({
    ...card,
    ...(highlights.get(card.id) ?? { snippet: null, highlights: [] }),
  }));
  const nextCursor =
    merged.length > offset + limit ? encodeSearchOffset(offset + limit) : null;
  return { mode: semantic ? "hybrid" : "lexical", items, nextCursor };
}

/**
 * Models close to the given model. The order is the cosine distance between
 * embeddings. When the model has no embedding or too few neighbors, the same
 * category fills the rest by downloads.
 */
export async function relatedModels(
  db: Db,
  viewer: Actor | null,
  modelId: string,
  requestedLimit: number,
): Promise<ModelCard[]> {
  const limit = Math.min(
    Math.max(
      Number.isFinite(requestedLimit) ? Math.trunc(requestedLimit) : 1,
      1,
    ),
    MAX_RELATED,
  );
  const source = await loadVisibleModel(db, viewer, modelId);
  const conditions = [...visibleConditions(viewer), ne(model.id, source.id)];

  const [own] = await db
    .select({ embedding: modelEmbedding.embedding })
    .from(modelEmbedding)
    .where(
      and(
        eq(modelEmbedding.modelId, source.id),
        eq(modelEmbedding.embedModel, EMBED_MODEL),
      ),
    );
  const ids = own
    ? await vectorCandidates(db, conditions, own.embedding, limit)
    : [];

  if (ids.length < limit && source.categoryId) {
    const rows = await db
      .select({ id: model.id })
      .from(model)
      .where(
        and(
          ...conditions,
          eq(model.categoryId, source.categoryId),
          ids.length > 0 ? notInArray(model.id, ids) : undefined,
        ),
      )
      .orderBy(desc(model.downloadCount), desc(model.id))
      .limit(limit - ids.length);
    ids.push(...rows.map((r) => r.id));
  }
  return loadCards(db, conditions, ids);
}
