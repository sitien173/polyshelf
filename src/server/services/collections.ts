import { randomUUID } from "node:crypto";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { checkRateLimit } from "../auth/rate-limit";
import type { Db, Tx } from "../db/client";
import {
  collection,
  collectionItem,
  model,
  modelMedia,
  user,
} from "../db/schema";
import { getStorage, type Storage } from "../storage/s3";
import { audit } from "./audit";
import { AppError } from "./errors";
import {
  assertCanWrite,
  canManage,
  decodeCursor,
  encodeCursor,
} from "./models";
import type { CreateCollectionInput, UpdateCollectionInput } from "./schemas";
import {
  decodeSearchOffset,
  encodeSearchOffset,
  type Highlighted,
  headlineOf,
  parseSearchQuery,
  pickHighlight,
  rankOf,
  SEARCH_CANDIDATES,
  searchPageLimit,
  tsqueryOf,
} from "./search-query";
import type { Actor, Page } from "./types";
import { managedModelCondition, visibleModelCondition } from "./visibility";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GET_URL_SECONDS = 300;
const DEFAULT_LIMIT = 24;
const MAX_LIMIT = 60;

type Executor = Db | Tx;
type CollectionRow = typeof collection.$inferSelect;

export type Collection = {
  id: string;
  name: string;
  description: string;
  visibility: CollectionRow["visibility"];
  ownerId: string;
  createdAt: Date;
  updatedAt: Date;
};

export type CollectionMember = {
  id: string;
  slug: string;
  title: string;
  addedAt: Date;
  thumbnailUrl: string | null;
};

export type CollectionDetail = Collection & {
  owner: { id: string; name: string };
  members: CollectionMember[];
  nextCursor: string | null;
};

export type CollectionCard = {
  id: string;
  name: string;
  description: string;
  visibility: CollectionRow["visibility"];
  itemCount: number;
};

function toCollection(row: CollectionRow): Collection {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    visibility: row.visibility,
    ownerId: row.ownerId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function pageLimit(limit: number | undefined): number {
  return Math.min(Math.max(limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
}

function basename(key: string): string {
  return key.slice(key.lastIndexOf("/") + 1);
}

/** Matches models by id or slug. An empty list matches nothing. */
function modelRefCondition(refs: string[]): SQL {
  const ids = refs.filter((r) => UUID.test(r));
  const slugs = refs.filter((r) => !UUID.test(r));
  return (
    or(
      ids.length ? inArray(model.id, ids) : undefined,
      slugs.length ? inArray(model.slug, slugs) : undefined,
    ) ?? sql`false`
  );
}

/** Lowercases UUID refs, because Postgres returns lowercase ids. Slugs stay as they are. */
function normalizeRefs(refs: string[]): string[] {
  return [...new Set(refs.map((r) => (UUID.test(r) ? r.toLowerCase() : r)))];
}

/** A model that the viewer sees, or owns, or manages as an admin. */
function memberVisibleCondition(viewer: Actor | null): SQL {
  return sql`(${or(managedModelCondition(viewer), visibleModelCondition(viewer))})`;
}

/** A private collection is `not_found` for everyone except its owner and admins. */
async function loadCollectionRow(
  db: Executor,
  viewer: Actor | null,
  id: string,
): Promise<CollectionRow> {
  const [row] = UUID.test(id)
    ? await db.select().from(collection).where(eq(collection.id, id))
    : [];
  if (
    !row ||
    (row.visibility === "private" && !canManage(viewer, row.ownerId))
  ) {
    throw new AppError("not_found", "Collection not found");
  }
  return row;
}

/**
 * Locks the collection row and checks it again, because a delete or a change
 * of visibility can commit between the first read and the lock.
 */
async function lockManagedCollection(
  tx: Tx,
  actor: Actor,
  id: string,
): Promise<CollectionRow> {
  const [row] = await tx
    .select()
    .from(collection)
    .where(eq(collection.id, id))
    .for("update");
  if (
    !row ||
    (row.visibility === "private" && !canManage(actor, row.ownerId))
  ) {
    throw new AppError("not_found", "Collection not found");
  }
  if (!canManage(actor, row.ownerId)) {
    throw new AppError("forbidden", "Only the owner or an admin can do this");
  }
  return row;
}

function checkCollectionWrite(actor: Actor): void {
  checkRateLimit("collectionWrite", actor.userId);
  if (actor.apiKeyId)
    checkRateLimit("collectionWrite", `key:${actor.apiKeyId}`);
}

/** Loads a collection that the actor may change. A read-only key is `forbidden`. */
async function loadManagedCollection(
  db: Executor,
  actor: Actor,
  id: string,
): Promise<CollectionRow> {
  assertCanWrite(actor);
  const row = await loadCollectionRow(db, actor, id);
  if (!canManage(actor, row.ownerId)) {
    throw new AppError("forbidden", "Only the owner or an admin can do this");
  }
  checkCollectionWrite(actor);
  return row;
}

/**
 * Adds models to a collection. A model that is a member already is skipped.
 * It returns true when at least one row is new.
 * The actor must manage the model or see it in lists, else the answer is `not_found`.
 * An unlisted model of another owner is `not_found`.
 */
async function addModelsTx(
  tx: Tx,
  actor: Actor,
  collectionId: string,
  refs: string[],
): Promise<boolean> {
  const unique = normalizeRefs(refs);
  if (unique.length === 0) return false;
  const found = await tx
    .select({ id: model.id, slug: model.slug })
    .from(model)
    .where(
      and(
        modelRefCondition(unique),
        isNull(model.deletedAt),
        or(managedModelCondition(actor), visibleModelCondition(actor)),
      ),
    );
  const ids = new Set<string>();
  for (const ref of unique) {
    const m = found.find((f) => f.id === ref || f.slug === ref);
    if (!m) throw new AppError("not_found", "Model not found");
    ids.add(m.id);
  }
  const inserted = await tx
    .insert(collectionItem)
    .values([...ids].map((modelId) => ({ collectionId, modelId })))
    .onConflictDoNothing()
    .returning({ modelId: collectionItem.modelId });
  return inserted.length > 0;
}

async function touchCollection(tx: Tx, id: string): Promise<void> {
  await tx
    .update(collection)
    .set({ updatedAt: new Date() })
    .where(eq(collection.id, id));
}

export async function createCollection(
  db: Db,
  actor: Actor,
  input: CreateCollectionInput,
): Promise<Collection> {
  assertCanWrite(actor);
  checkCollectionWrite(actor);
  const id = randomUUID();
  const row = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(collection)
      .values({
        id,
        ownerId: actor.userId,
        name: input.name,
        description: input.description,
        visibility: input.visibility,
      })
      .returning();
    await addModelsTx(tx, actor, id, input.models ?? []);
    await audit(tx, actor, "collection.create", "collection", id);
    return created;
  });
  return toCollection(row);
}

export async function updateCollection(
  db: Db,
  actor: Actor,
  id: string,
  input: UpdateCollectionInput,
): Promise<Collection> {
  const fields = [input.name, input.description, input.visibility];
  if (fields.every((v) => v === undefined)) {
    throw new AppError("invalid_input", "Provide at least one field to update");
  }
  const current = await loadManagedCollection(db, actor, id);
  const row = await db.transaction(async (tx) => {
    await lockManagedCollection(tx, actor, current.id);
    const [updated] = await tx
      .update(collection)
      .set({
        name: input.name,
        description: input.description,
        visibility: input.visibility,
      })
      .where(eq(collection.id, current.id))
      .returning();
    await audit(tx, actor, "collection.update", "collection", current.id);
    return updated;
  });
  return toCollection(row);
}

/** Deletes a collection for good. The item rows cascade. The models stay. */
export async function deleteCollection(
  db: Db,
  actor: Actor,
  id: string,
): Promise<void> {
  const current = await loadManagedCollection(db, actor, id);
  await db.transaction(async (tx) => {
    // A delete from another transaction gives `not_found` here, with no audit entry.
    const locked = await lockManagedCollection(tx, actor, current.id);
    await tx.delete(collection).where(eq(collection.id, locked.id));
    await audit(tx, actor, "collection.delete", "collection", locked.id);
  });
}

export async function getCollection(
  db: Db,
  storage: Storage,
  viewer: Actor | null,
  id: string,
  query: { cursor?: string; limit?: number },
): Promise<CollectionDetail> {
  const limit = pageLimit(query.limit);
  const cursorTs = sql<string>`to_char(${collectionItem.addedAt} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
  // One snapshot for the access check and the members, so a collection that
  // turns private never shows members that were added after the change.
  const { row, owner, rows } = await db.transaction(
    async (tx) => {
      const row = await loadCollectionRow(tx, viewer, id);
      const [owner] = await tx
        .select({ id: user.id, name: user.name })
        .from(user)
        .where(eq(user.id, row.ownerId));
      const conditions: (SQL | undefined)[] = [
        eq(collectionItem.collectionId, row.id),
        isNull(model.deletedAt),
        memberVisibleCondition(viewer),
      ];
      if (query.cursor) {
        const c = decodeCursor(query.cursor, "newest");
        conditions.push(
          sql`(${collectionItem.addedAt}, ${collectionItem.modelId}) < (${c.value}::timestamptz, ${c.id}::uuid)`,
        );
      }
      const rows = await tx
        .select({
          id: model.id,
          slug: model.slug,
          title: model.title,
          addedAt: collectionItem.addedAt,
          thumbnailKey: modelMedia.storageKey,
          cursorTs,
        })
        .from(collectionItem)
        .innerJoin(model, eq(model.id, collectionItem.modelId))
        .leftJoin(
          modelMedia,
          and(
            eq(modelMedia.id, model.thumbnailMediaId),
            eq(modelMedia.status, "ready"),
          ),
        )
        .where(and(...conditions))
        .orderBy(desc(collectionItem.addedAt), desc(collectionItem.modelId))
        .limit(limit + 1);
      return { row, owner, rows };
    },
    { isolationLevel: "repeatable read" },
  );
  const page = rows.slice(0, limit);
  const members = await Promise.all(
    page.map(
      async (r): Promise<CollectionMember> => ({
        id: r.id,
        slug: r.slug,
        title: r.title,
        addedAt: r.addedAt,
        thumbnailUrl: r.thumbnailKey
          ? await storage.presignGet(
              r.thumbnailKey,
              basename(r.thumbnailKey),
              GET_URL_SECONDS,
            )
          : null,
      }),
    ),
  );
  const last = page[page.length - 1];
  return {
    ...toCollection(row),
    owner,
    members,
    nextCursor:
      rows.length > limit && last ? encodeCursor(last.cursorTs, last.id) : null,
  };
}

/** Counts the members that the viewer sees, so a hidden model is not in the count. */
async function countVisibleItems(
  db: Executor,
  viewer: Actor | null,
  ids: string[],
): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({
      collectionId: collectionItem.collectionId,
      count: sql<number>`count(*)`.mapWith(Number),
    })
    .from(collectionItem)
    .innerJoin(model, eq(model.id, collectionItem.modelId))
    .where(
      and(
        inArray(collectionItem.collectionId, ids),
        isNull(model.deletedAt),
        memberVisibleCondition(viewer),
      ),
    )
    .groupBy(collectionItem.collectionId);
  return new Map(rows.map((r) => [r.collectionId, r.count]));
}

export async function listMyCollections(
  db: Db,
  actor: Actor,
  query: { cursor?: string; limit?: number },
): Promise<Page<CollectionCard>> {
  const limit = pageLimit(query.limit);
  const conditions: (SQL | undefined)[] = [
    eq(collection.ownerId, actor.userId),
  ];
  if (query.cursor) {
    const c = decodeCursor(query.cursor, "newest");
    conditions.push(
      sql`(${collection.createdAt}, ${collection.id}) < (${c.value}::timestamptz, ${c.id}::uuid)`,
    );
  }
  const cursorTs = sql<string>`to_char(${collection.createdAt} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
  const rows = await db
    .select({
      id: collection.id,
      name: collection.name,
      description: collection.description,
      visibility: collection.visibility,
      cursorTs,
    })
    .from(collection)
    .where(and(...conditions))
    .orderBy(desc(collection.createdAt), desc(collection.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const counts = await countVisibleItems(
    db,
    actor,
    page.map((r) => r.id),
  );
  const last = page[page.length - 1];
  return {
    items: page.map(({ cursorTs: _ts, ...card }) => ({
      ...card,
      itemCount: counts.get(card.id) ?? 0,
    })),
    nextCursor:
      rows.length > limit && last ? encodeCursor(last.cursorTs, last.id) : null,
  };
}

/**
 * Lists the collections of the actor, each flagged by whether it holds the
 * model. A model that the actor cannot see counts as not held, as in `getCollection`.
 */
export async function listCollectionsForModel(
  db: Db,
  actor: Actor,
  modelId: string,
): Promise<{ id: string; name: string; contains: boolean }[]> {
  if (!UUID.test(modelId)) return [];
  const id = modelId.toLowerCase();
  // The join with `user` makes Drizzle prefix each column, so the subquery
  // binds `collection.id` and not `model.id`.
  return db
    .select({
      id: collection.id,
      name: collection.name,
      contains: sql<boolean>`exists (
        select 1 from ${collectionItem}
        inner join ${model} on ${model.id} = ${collectionItem.modelId}
        where ${collectionItem.collectionId} = ${collection.id}
          and ${collectionItem.modelId} = ${id}::uuid
          and ${model.deletedAt} is null
          and ${memberVisibleCondition(actor)}
      )`,
    })
    .from(collection)
    .innerJoin(user, eq(user.id, collection.ownerId))
    .where(eq(collection.ownerId, actor.userId))
    .orderBy(asc(collection.name), asc(collection.id));
}

/** `change` returns true when it changed a row. A no-op touches nothing and writes no audit entry. */
async function changeMembers(
  db: Db,
  actor: Actor,
  id: string,
  action: string,
  change: (tx: Tx, row: CollectionRow) => Promise<boolean>,
): Promise<CollectionDetail> {
  const current = await loadManagedCollection(db, actor, id);
  await db.transaction(async (tx) => {
    const locked = await lockManagedCollection(tx, actor, current.id);
    if (!(await change(tx, locked))) return;
    await touchCollection(tx, locked.id);
    await audit(tx, actor, action, "collection", locked.id);
  });
  return getCollection(db, getStorage(), actor, current.id, {});
}

export function addCollectionModels(
  db: Db,
  actor: Actor,
  id: string,
  models: string[],
): Promise<CollectionDetail> {
  return changeMembers(db, actor, id, "collection.add_models", (tx, row) =>
    addModelsTx(tx, actor, row.id, models),
  );
}

export function removeCollectionModels(
  db: Db,
  actor: Actor,
  id: string,
  models: string[],
): Promise<CollectionDetail> {
  return changeMembers(
    db,
    actor,
    id,
    "collection.remove_models",
    async (tx, row) => {
      const refs = normalizeRefs(models);
      // The lookup skips the visibility rule, so an owner can remove a hidden model.
      const found = await tx
        .select({ id: model.id })
        .from(model)
        .where(modelRefCondition(refs));
      if (found.length === 0) return false;
      const removed = await tx
        .delete(collectionItem)
        .where(
          and(
            eq(collectionItem.collectionId, row.id),
            inArray(
              collectionItem.modelId,
              found.map((f) => f.id),
            ),
          ),
        )
        .returning({ modelId: collectionItem.modelId });
      return removed.length > 0;
    },
  );
}

/** Searches public collections only. Private and unlisted ones never appear, for every viewer. */
export async function searchCollections(
  db: Db,
  _storage: Storage,
  viewer: Actor | null,
  query: { q: string; limit?: number; cursor?: string },
): Promise<Page<CollectionCard & Highlighted>> {
  const offset = query.cursor ? decodeSearchOffset(query.cursor) : 0;
  const limit = searchPageLimit(query.limit);
  const { tsquery, headlineQuery } = parseSearchQuery(query.q.trim());
  if (!tsquery) return { items: [], nextCursor: null };

  const match = sql`${collection.searchTsv} @@ ${tsqueryOf(tsquery)}`;
  const rank = rankOf(collection.searchTsv, tsquery);
  const found = await db
    .select({ id: collection.id })
    .from(collection)
    .where(and(eq(collection.visibility, "public"), match))
    .orderBy(desc(rank), desc(collection.createdAt), desc(collection.id))
    .limit(SEARCH_CANDIDATES);
  const ids = found.map((r) => r.id).slice(offset, offset + limit);
  if (ids.length === 0) return { items: [], nextCursor: null };

  const rows = await db
    .select({
      id: collection.id,
      name: collection.name,
      description: collection.description,
      visibility: collection.visibility,
      // An exclusion-only query has no word to mark.
      texts: headlineQuery
        ? sql<
            (string | null)[]
          >`array[${headlineOf(collection.name, headlineQuery)}, ${headlineOf(collection.description, headlineQuery)}]`
        : sql<(string | null)[]>`array[]::text[]`,
    })
    .from(collection)
    // The ranking query checked this already. A collection can turn private since then.
    .where(
      and(inArray(collection.id, ids), eq(collection.visibility, "public")),
    );
  const counts = await countVisibleItems(db, viewer, ids);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const items = ids.flatMap((id) => {
    const r = byId.get(id);
    if (!r) return [];
    const { texts, ...card } = r;
    return [
      { ...card, itemCount: counts.get(id) ?? 0, ...pickHighlight(texts) },
    ];
  });
  return {
    items,
    nextCursor:
      found.length > offset + limit ? encodeSearchOffset(offset + limit) : null,
  };
}
