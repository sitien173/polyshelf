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
import { kit, kitModel, model, modelMedia, user } from "../db/schema";
import { errorSummary, logger } from "../observability/logger";
import { enqueue as defaultEnqueue, type Enqueue } from "../queue/boss";
import { getStorage, type Storage } from "../storage/s3";
import { audit } from "./audit";
import { recordKitDownload } from "./downloads";
import { AppError } from "./errors";
import { loadKitState } from "./kit-zip";
import {
  assertCanWrite,
  canManage,
  decodeCursor,
  encodeCursor,
} from "./models";
import type { CreateKitInput, UpdateKitInput } from "./schemas";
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
import { toSlug } from "./slug";
import type { Actor, Channel, Page } from "./types";
import { managedModelCondition, visibleModelCondition } from "./visibility";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GET_URL_SECONDS = 300;
const DEFAULT_LIMIT = 24;
const MAX_LIMIT = 60;
/** A burst of edits makes one build. */
const BUILD_DELAY_SECONDS = 30;

type Deps = { enqueue: Enqueue };
type Executor = Db | Tx;
type KitRow = typeof kit.$inferSelect;

export type Kit = {
  id: string;
  slug: string;
  title: string;
  description: string;
  visibility: KitRow["visibility"];
  ownerId: string;
  coverModelId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type KitMember = {
  id: string;
  slug: string;
  title: string;
  position: number;
  thumbnailUrl: string | null;
};

export type KitDetail = Kit & {
  owner: { id: string; name: string };
  members: KitMember[];
  coverUrl: string | null;
};

export type KitCard = {
  id: string;
  slug: string;
  title: string;
  ownerName: string;
  memberCount: number;
  coverUrl: string | null;
};

export type KitDownload =
  | {
      status: "ready";
      url: string;
      expiresAt: string;
      sizeBytes: number;
      sha256: string;
    }
  | { status: "building" }
  | { status: "failed"; reason: string };

function toKit(row: KitRow): Kit {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    visibility: row.visibility,
    ownerId: row.ownerId,
    coverModelId: row.coverModelId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function basename(key: string): string {
  return key.slice(key.lastIndexOf("/") + 1);
}

function kitRefCondition(ref: string): SQL {
  return UUID.test(ref) ? eq(kit.id, ref) : eq(kit.slug, ref);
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

async function loadKitRow(db: Executor, ref: string): Promise<KitRow> {
  const [row] = await db
    .select()
    .from(kit)
    .where(and(kitRefCondition(ref), isNull(kit.deletedAt)));
  if (!row) throw new AppError("not_found", "Kit not found");
  return row;
}

function checkKitWrite(actor: Actor): void {
  checkRateLimit("kitWrite", actor.userId);
  if (actor.apiKeyId) checkRateLimit("kitWrite", `key:${actor.apiKeyId}`);
}

/** Loads a kit that the actor may change. A read-only key is `forbidden`. */
async function loadManagedKit(
  db: Executor,
  actor: Actor,
  ref: string,
): Promise<KitRow> {
  assertCanWrite(actor);
  const row = await loadKitRow(db, ref);
  if (!canManage(actor, row.ownerId)) {
    throw new AppError("forbidden", "Only the owner or an admin can do this");
  }
  checkKitWrite(actor);
  return row;
}

/**
 * Locks the kit row, so that position changes of one kit run one after the other.
 * It returns the row as the lock sees it, so a caller compares against the committed state.
 */
async function lockKit(tx: Tx, kitId: string): Promise<KitRow> {
  const [row] = await tx
    .select()
    .from(kit)
    .where(and(eq(kit.id, kitId), isNull(kit.deletedAt)))
    .for("update");
  if (!row) throw new AppError("not_found", "Kit not found");
  return row;
}

/**
 * Sets `member_text` to the titles of the members that every visitor sees, in position
 * order. A hidden model title never reaches kit search. The raw statement leaves `updated_at` alone.
 */
async function refreshMemberText(
  db: Executor,
  kitIds: string[],
): Promise<void> {
  if (kitIds.length === 0) return;
  await db.execute(sql`
    update ${kit} set member_text = coalesce((
      select string_agg(m.title, ' ' order by km.position)
      from ${kitModel} km
      inner join ${model} m on m.id = km.model_id
      where km.kit_id = ${kit.id} and m.deleted_at is null
        and m.status = 'ready' and m.visibility = 'public'
    ), '')
    where ${inArray(kit.id, kitIds)}
  `);
}

/**
 * Queues one ZIP build for the kit. A failure only logs, because the caller has
 * committed its change already, and a later download queues the build again.
 */
export async function enqueueKitBuild(
  enqueue: Enqueue,
  kitId: string,
): Promise<void> {
  try {
    await enqueue(
      "build-kit-zip",
      { kitId },
      { singletonKey: kitId, startAfter: BUILD_DELAY_SECONDS },
    );
  } catch (error) {
    logger.error(
      { err: errorSummary(error), kitId },
      "kit build enqueue failed",
    );
  }
}

/**
 * Queues a ZIP build for each kit that holds the model. It never throws into
 * the caller, whose own change is committed already. A failure only logs.
 */
export async function enqueueKitRebuilds(
  db: Executor,
  enqueue: Enqueue,
  modelId: string,
): Promise<void> {
  try {
    const rows = await db
      .selectDistinct({ kitId: kitModel.kitId })
      .from(kitModel)
      .innerJoin(kit, eq(kit.id, kitModel.kitId))
      .where(and(eq(kitModel.modelId, modelId), isNull(kit.deletedAt)));
    await refreshMemberText(
      db,
      rows.map((r) => r.kitId),
    );
    for (const { kitId } of rows) await enqueueKitBuild(enqueue, kitId);
  } catch (error) {
    logger.error({ err: errorSummary(error), modelId }, "kit rebuild failed");
  }
}

/**
 * Adds models to the end of a kit. A model that is already a member is skipped.
 * A model of another user is `forbidden` when the actor sees it, else `not_found`.
 */
async function addModelsTx(
  tx: Tx,
  actor: Actor,
  kitRow: KitRow,
  refs: string[],
): Promise<void> {
  const unique = [...new Set(refs)];
  if (unique.length === 0) return;
  const found = await tx
    .select({
      id: model.id,
      slug: model.slug,
      ownerId: model.ownerId,
      deletedAt: model.deletedAt,
      seen: sql<boolean>`(${or(managedModelCondition(actor), visibleModelCondition(actor, { link: true }))})`,
    })
    .from(model)
    .where(modelRefCondition(unique))
    // Sorted row locks keep two parallel changes from waiting on each other.
    .orderBy(asc(model.id))
    .for("update");
  const ids = new Set<string>();
  for (const ref of unique) {
    const m = found.find((f) => f.id === ref || f.slug === ref);
    if (!m || m.deletedAt || (!m.seen && m.ownerId !== kitRow.ownerId)) {
      throw new AppError("not_found", "Model not found");
    }
    if (m.ownerId !== kitRow.ownerId) {
      throw new AppError(
        "forbidden",
        "A kit can hold only models of its owner",
      );
    }
    ids.add(m.id);
  }
  const existing = await tx
    .select({ modelId: kitModel.modelId })
    .from(kitModel)
    .where(eq(kitModel.kitId, kitRow.id));
  const have = new Set(existing.map((e) => e.modelId));
  const fresh = [...ids].filter((id) => !have.has(id));
  if (fresh.length === 0) return;
  const [{ next }] = await tx
    .select({
      next: sql<number>`coalesce(max(${kitModel.position}), -1) + 1`.mapWith(
        Number,
      ),
    })
    .from(kitModel)
    .where(eq(kitModel.kitId, kitRow.id));
  await tx.insert(kitModel).values(
    fresh.map((modelId, i) => ({
      kitId: kitRow.id,
      modelId,
      ownerId: kitRow.ownerId,
      position: next + i,
    })),
  );
}

/** Returns the model ids of the members that match the refs, in the order of the refs. */
async function memberIds(
  tx: Executor,
  kitId: string,
  refs: string[],
): Promise<string[]> {
  const rows = await tx
    .select({ id: model.id, slug: model.slug })
    .from(kitModel)
    .innerJoin(model, eq(model.id, kitModel.modelId))
    .where(and(eq(kitModel.kitId, kitId), modelRefCondition(refs)));
  const ids: string[] = [];
  for (const ref of refs) {
    const row = rows.find((r) => r.id === ref || r.slug === ref);
    if (row && !ids.includes(row.id)) ids.push(row.id);
  }
  return ids;
}

/** Sets the positions to 0, 1, 2, and so on, in the order of `ids`. The unique key is deferred, so one statement can swap positions. */
async function setPositions(
  tx: Tx,
  kitId: string,
  ids: string[],
): Promise<void> {
  if (ids.length === 0) return;
  const values = sql.join(
    ids.map((id, i) => sql`(${id}::uuid, ${i}::int)`),
    sql`, `,
  );
  await tx.execute(sql`
    update kit_model set position = v.pos
    from (values ${values}) as v(model_id, pos)
    where kit_model.kit_id = ${kitId} and kit_model.model_id = v.model_id
  `);
}

async function touchKit(tx: Tx, kitId: string): Promise<void> {
  await tx.update(kit).set({ updatedAt: new Date() }).where(eq(kit.id, kitId));
}

export async function createKit(
  db: Db,
  actor: Actor,
  input: CreateKitInput,
  deps: Deps = { enqueue: defaultEnqueue },
): Promise<Kit> {
  assertCanWrite(actor);
  checkKitWrite(actor);
  const id = randomUUID();
  const row = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(kit)
      .values({
        id,
        slug: `${toSlug(input.title)}-${id.slice(0, 8)}`,
        ownerId: actor.userId,
        title: input.title,
        description: input.description,
        visibility: input.visibility,
      })
      .returning();
    await addModelsTx(tx, actor, created, input.models ?? []);
    await refreshMemberText(tx, [id]);
    await audit(tx, actor, "kit.create", "kit", id);
    return created;
  });
  await enqueueKitBuild(deps.enqueue, id);
  return toKit(row);
}

export async function updateKit(
  db: Db,
  actor: Actor,
  idOrSlug: string,
  input: UpdateKitInput,
  deps: Deps = { enqueue: defaultEnqueue },
): Promise<Kit> {
  const current = await loadManagedKit(db, actor, idOrSlug);
  const { row, titleChanged } = await db.transaction(async (tx) => {
    // Another edit can commit between the read above and the lock, so only the lock gives the committed title.
    const locked = await lockKit(tx, current.id);
    let coverModelId: string | null | undefined;
    if (input.coverModel === null) coverModelId = null;
    else if (input.coverModel !== undefined) {
      const [member] = await memberIds(tx, current.id, [input.coverModel]);
      if (!member) {
        throw new AppError("invalid_input", "The cover must be a kit member");
      }
      coverModelId = member;
    }
    const [updated] = await tx
      .update(kit)
      .set({
        title: input.title,
        description: input.description,
        visibility: input.visibility,
        coverModelId,
      })
      .where(eq(kit.id, current.id))
      .returning();
    await audit(tx, actor, "kit.update", "kit", current.id);
    // Only the title changes the ZIP.
    return {
      row: updated,
      titleChanged: input.title !== undefined && input.title !== locked.title,
    };
  });
  if (titleChanged) await enqueueKitBuild(deps.enqueue, current.id);
  return toKit(row);
}

/** Deletes a kit softly. Its ZIP object stays until a later purge. */
export async function deleteKit(
  db: Db,
  actor: Actor,
  idOrSlug: string,
): Promise<void> {
  const current = await loadManagedKit(db, actor, idOrSlug);
  await db.transaction(async (tx) => {
    await tx
      .update(kit)
      .set({ deletedAt: new Date() })
      .where(eq(kit.id, current.id));
    await audit(tx, actor, "kit.delete", "kit", current.id);
  });
}

export async function getKit(
  db: Db,
  storage: Storage,
  viewer: Actor | null,
  idOrSlug: string,
): Promise<KitDetail> {
  // Anyone with the link sees a public or unlisted kit.
  const row = await loadKitRow(db, idOrSlug);
  const [owner] = await db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(eq(user.id, row.ownerId));
  const rows = await db
    .select({
      id: model.id,
      slug: model.slug,
      title: model.title,
      position: kitModel.position,
      thumbnailKey: modelMedia.storageKey,
    })
    .from(kitModel)
    .innerJoin(model, eq(model.id, kitModel.modelId))
    .leftJoin(
      modelMedia,
      and(
        eq(modelMedia.id, model.thumbnailMediaId),
        eq(modelMedia.status, "ready"),
      ),
    )
    .where(
      and(
        eq(kitModel.kitId, row.id),
        isNull(model.deletedAt),
        or(managedModelCondition(viewer), visibleModelCondition(viewer)),
      ),
    )
    .orderBy(asc(kitModel.position));
  const members = await Promise.all(
    rows.map(
      async (r): Promise<KitMember> => ({
        id: r.id,
        slug: r.slug,
        title: r.title,
        position: r.position,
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
  // The cover shows only when the viewer sees that member.
  const cover = members.find((m) => m.id === row.coverModelId);
  return {
    ...toKit(row),
    coverModelId: cover?.id ?? null,
    owner,
    members,
    coverUrl: cover?.thumbnailUrl ?? null,
  };
}

export async function listKits(
  db: Db,
  viewer: Actor | null,
  query: { owner?: string; cursor?: string; limit?: number },
): Promise<Page<KitCard>> {
  const limit = Math.min(Math.max(query.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
  let ownerId: string | undefined;
  if (query.owner === "me") {
    if (!viewer) throw new AppError("unauthorized", "Authentication required.");
    ownerId = viewer.userId;
  } else ownerId = query.owner;
  // Only the owner sees an unlisted kit in a list.
  const ownerView = !!viewer && !!ownerId && viewer.userId === ownerId;

  const conditions: (SQL | undefined)[] = [isNull(kit.deletedAt)];
  if (!ownerView) conditions.push(eq(kit.visibility, "public"));
  if (ownerId) conditions.push(eq(kit.ownerId, ownerId));
  if (query.cursor) {
    const c = decodeCursor(query.cursor, "newest");
    conditions.push(
      sql`(${kit.createdAt}, ${kit.id}) < (${c.value}::timestamptz, ${c.id}::uuid)`,
    );
  }
  const memberCount = sql<number>`(
    select count(*) from ${kitModel}
    inner join ${model} on ${model.id} = ${kitModel.modelId}
    where ${kitModel.kitId} = ${kit.id} and ${model.deletedAt} is null
      and (${or(managedModelCondition(viewer), visibleModelCondition(viewer))})
  )`.mapWith(Number);
  const cursorTs = sql<string>`to_char(${kit.createdAt} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

  const rows = await db
    .select({
      id: kit.id,
      slug: kit.slug,
      title: kit.title,
      ownerName: user.name,
      coverModelId: kit.coverModelId,
      memberCount,
      cursorTs,
    })
    .from(kit)
    .innerJoin(user, eq(user.id, kit.ownerId))
    .where(and(...conditions))
    .orderBy(desc(kit.createdAt), desc(kit.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);

  // The cover counts only when the viewer sees that model.
  const coverIds = page.flatMap((r) =>
    r.coverModelId ? [r.coverModelId] : [],
  );
  const covers =
    coverIds.length === 0
      ? []
      : await db
          .select({ id: model.id, key: modelMedia.storageKey })
          .from(model)
          .innerJoin(
            modelMedia,
            and(
              eq(modelMedia.id, model.thumbnailMediaId),
              eq(modelMedia.status, "ready"),
            ),
          )
          .where(
            and(
              inArray(model.id, coverIds),
              isNull(model.deletedAt),
              or(managedModelCondition(viewer), visibleModelCondition(viewer)),
            ),
          );
  const storage = getStorage();
  const items = await Promise.all(
    page.map(async (r): Promise<KitCard> => {
      const cover = covers.find((c) => c.id === r.coverModelId);
      return {
        id: r.id,
        slug: r.slug,
        title: r.title,
        ownerName: r.ownerName,
        memberCount: r.memberCount,
        coverUrl: cover
          ? await storage.presignGet(
              cover.key,
              basename(cover.key),
              GET_URL_SECONDS,
            )
          : null,
      };
    }),
  );
  const last = page[page.length - 1];
  return {
    items,
    nextCursor:
      rows.length > limit && last ? encodeCursor(last.cursorTs, last.id) : null,
  };
}

async function changeMembers(
  db: Db,
  actor: Actor,
  idOrSlug: string,
  deps: Deps,
  change: (tx: Tx, kitRow: KitRow) => Promise<void>,
): Promise<KitDetail> {
  const current = await loadManagedKit(db, actor, idOrSlug);
  await db.transaction(async (tx) => {
    await lockKit(tx, current.id);
    await change(tx, current);
    await refreshMemberText(tx, [current.id]);
    await touchKit(tx, current.id);
  });
  await enqueueKitBuild(deps.enqueue, current.id);
  return getKit(db, getStorage(), actor, current.id);
}

export function addKitModels(
  db: Db,
  actor: Actor,
  idOrSlug: string,
  models: string[],
  deps: Deps = { enqueue: defaultEnqueue },
): Promise<KitDetail> {
  return changeMembers(db, actor, idOrSlug, deps, async (tx, kitRow) => {
    await addModelsTx(tx, actor, kitRow, models);
    await audit(tx, actor, "kit.add_models", "kit", kitRow.id);
  });
}

export function removeKitModels(
  db: Db,
  actor: Actor,
  idOrSlug: string,
  models: string[],
  deps: Deps = { enqueue: defaultEnqueue },
): Promise<KitDetail> {
  return changeMembers(db, actor, idOrSlug, deps, async (tx, kitRow) => {
    const removed = await memberIds(tx, kitRow.id, models);
    if (removed.length === 0) return;
    await tx
      .delete(kitModel)
      .where(
        and(eq(kitModel.kitId, kitRow.id), inArray(kitModel.modelId, removed)),
      );
    await tx
      .update(kit)
      .set({ coverModelId: null })
      .where(and(eq(kit.id, kitRow.id), inArray(kit.coverModelId, removed)));
    const left = await tx
      .select({ modelId: kitModel.modelId })
      .from(kitModel)
      .where(eq(kitModel.kitId, kitRow.id))
      .orderBy(asc(kitModel.position));
    await setPositions(
      tx,
      kitRow.id,
      left.map((l) => l.modelId),
    );
    await audit(tx, actor, "kit.remove_models", "kit", kitRow.id);
  });
}

/** Sets the full order. The list must name each member once and no other model. */
export function reorderKitModels(
  db: Db,
  actor: Actor,
  idOrSlug: string,
  models: string[],
  deps: Deps = { enqueue: defaultEnqueue },
): Promise<KitDetail> {
  return changeMembers(db, actor, idOrSlug, deps, async (tx, kitRow) => {
    const ordered = await memberIds(tx, kitRow.id, models);
    const members = await tx
      .select({ id: model.id, deletedAt: model.deletedAt })
      .from(kitModel)
      .innerJoin(model, eq(model.id, kitModel.modelId))
      .where(eq(kitModel.kitId, kitRow.id))
      .orderBy(asc(kitModel.position));
    // A deleted model stays a member but no list shows it, so the list names the others.
    const live = new Set(members.filter((m) => !m.deletedAt).map((m) => m.id));
    if (
      ordered.length !== models.length ||
      ordered.length !== live.size ||
      !ordered.every((id) => live.has(id))
    ) {
      throw new AppError(
        "invalid_input",
        "The list must name each non-deleted member of the kit exactly once",
      );
    }
    // Members of deleted models keep their rows and go after the others.
    const deleted = members.filter((m) => m.deletedAt).map((m) => m.id);
    await setPositions(tx, kitRow.id, [...ordered, ...deleted]);
    await audit(tx, actor, "kit.reorder", "kit", kitRow.id);
  });
}

/** Reads the kit row and its current hash in one snapshot, so an edit between the reads cannot pair a new row with an old hash. */
async function readKitSnapshot(db: Db, idOrSlug: string) {
  return db.transaction(
    async (tx) => {
      const row = await loadKitRow(tx, idOrSlug);
      return { row, hash: (await loadKitState(tx, row)).hash };
    },
    { isolationLevel: "repeatable read" },
  );
}

/**
 * Returns the cached ZIP only when its hash equals the hash of the members now.
 * Else the answer is `building`, and the call queues a build in case none is queued. A failure counts
 * only for the hash that failed, so an edit that fixes the cause shows `building`.
 */
export async function getKitDownload(
  db: Db,
  storage: Storage,
  viewer: Actor | null,
  idOrSlug: string,
  channel: Channel,
  deps: Deps = { enqueue: defaultEnqueue },
): Promise<KitDownload> {
  if (!viewer) throw new AppError("unauthorized", "Authentication required.");
  checkRateLimit("download", viewer.userId);
  if (viewer.apiKeyId) checkRateLimit("download", `key:${viewer.apiKeyId}`);

  const { row, hash } = await readKitSnapshot(db, idOrSlug);
  if (row.zipHash !== hash) {
    // A missed rebuild heals here. The queue merges duplicates by the kit key.
    await enqueueKitBuild(deps.enqueue, row.id);
    return { status: "building" };
  }
  if (row.zipStatus === "failed") {
    return { status: "failed", reason: row.zipError ?? "The build failed" };
  }
  if (
    row.zipStatus !== "ready" ||
    !row.zipKey ||
    row.zipSizeBytes === null ||
    !row.zipSha256
  ) {
    return { status: "building" };
  }
  const url = await storage.presignGet(
    row.zipKey,
    `${row.slug}.zip`,
    GET_URL_SECONDS,
  );
  // An edit or a new build can commit while the URL is signed. Then the URL is stale.
  const after = await readKitSnapshot(db, row.id);
  if (after.row.zipKey !== row.zipKey || after.hash !== hash) {
    await enqueueKitBuild(deps.enqueue, row.id);
    return { status: "building" };
  }
  await recordKitDownload(db, viewer, row.id, channel);
  return {
    status: "ready",
    url,
    expiresAt: new Date(Date.now() + GET_URL_SECONDS * 1000).toISOString(),
    sizeBytes: row.zipSizeBytes,
    sha256: row.zipSha256,
  };
}

/** The kits that search shows to every viewer. Every search query repeats it, so a kit that changes mid-search drops out. */
const searchableKit = () =>
  and(isNull(kit.deletedAt), eq(kit.visibility, "public")) as SQL;

/** Builds cards for the ids and keeps the order of the ids. */
async function loadKitCards(
  db: Db,
  storage: Storage,
  viewer: Actor | null,
  ids: string[],
): Promise<KitCard[]> {
  if (ids.length === 0) return [];
  const memberCount = sql<number>`(
    select count(*) from ${kitModel}
    inner join ${model} on ${model.id} = ${kitModel.modelId}
    where ${kitModel.kitId} = ${kit.id} and ${model.deletedAt} is null
      and (${or(managedModelCondition(viewer), visibleModelCondition(viewer))})
  )`.mapWith(Number);
  const rows = await db
    .select({
      id: kit.id,
      slug: kit.slug,
      title: kit.title,
      ownerName: user.name,
      coverModelId: kit.coverModelId,
      memberCount,
    })
    .from(kit)
    .innerJoin(user, eq(user.id, kit.ownerId))
    .where(and(inArray(kit.id, ids), searchableKit()));
  const coverIds = rows.flatMap((r) =>
    r.coverModelId ? [r.coverModelId] : [],
  );
  // The cover counts only when the viewer sees that model.
  const covers =
    coverIds.length === 0
      ? []
      : await db
          .select({ id: model.id, key: modelMedia.storageKey })
          .from(model)
          .innerJoin(
            modelMedia,
            and(
              eq(modelMedia.id, model.thumbnailMediaId),
              eq(modelMedia.status, "ready"),
            ),
          )
          .where(
            and(
              inArray(model.id, coverIds),
              isNull(model.deletedAt),
              or(managedModelCondition(viewer), visibleModelCondition(viewer)),
            ),
          );
  const byId = new Map(rows.map((r) => [r.id, r]));
  const cards: KitCard[] = [];
  for (const id of ids) {
    const r = byId.get(id);
    if (!r) continue;
    const cover = covers.find((c) => c.id === r.coverModelId);
    cards.push({
      id: r.id,
      slug: r.slug,
      title: r.title,
      ownerName: r.ownerName,
      memberCount: r.memberCount,
      coverUrl: cover
        ? await storage.presignGet(
            cover.key,
            basename(cover.key),
            GET_URL_SECONDS,
          )
        : null,
    });
  }
  return cards;
}

/**
 * Searches the kits that `listKits` shows to every viewer: public and not deleted.
 * The rank is `ts_rank_cd` over the title, the member titles, and the description.
 */
export async function searchKits(
  db: Db,
  storage: Storage,
  viewer: Actor | null,
  query: { q: string; limit?: number; cursor?: string },
): Promise<Page<KitCard & Highlighted>> {
  const offset = query.cursor ? decodeSearchOffset(query.cursor) : 0;
  const limit = searchPageLimit(query.limit);
  const { tsquery, headlineQuery } = parseSearchQuery(query.q.trim());
  if (!tsquery) return { items: [], nextCursor: null };

  const rank = rankOf(kit.searchTsv, tsquery);
  const found = await db
    .select({ id: kit.id })
    .from(kit)
    .where(and(searchableKit(), sql`${kit.searchTsv} @@ ${tsqueryOf(tsquery)}`))
    .orderBy(desc(rank), desc(kit.createdAt), desc(kit.id))
    .limit(SEARCH_CANDIDATES);
  const ids = found.map((r) => r.id).slice(offset, offset + limit);

  const [cards, heads] = await Promise.all([
    loadKitCards(db, storage, viewer, ids),
    // An exclusion-only query has no word to mark.
    ids.length === 0 || !headlineQuery
      ? []
      : db
          .select({
            id: kit.id,
            texts: sql<
              (string | null)[]
            >`array[${headlineOf(kit.title, headlineQuery)}, ${headlineOf(kit.memberText, headlineQuery)}, ${headlineOf(kit.description, headlineQuery)}]`,
          })
          .from(kit)
          .where(and(inArray(kit.id, ids), searchableKit())),
  ]);
  const highlights = new Map(heads.map((h) => [h.id, pickHighlight(h.texts)]));
  return {
    items: cards.map((card) => ({
      ...card,
      ...(highlights.get(card.id) ?? { snippet: null, highlights: [] }),
    })),
    nextCursor:
      found.length > offset + limit ? encodeSearchOffset(offset + limit) : null,
  };
}
