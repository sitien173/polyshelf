import { randomUUID } from "node:crypto";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  isNull,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { checkRateLimit } from "../auth/rate-limit";
import type { Db, Tx } from "../db/client";
import {
  category,
  type ModelStats,
  model,
  modelFile,
  modelMedia,
  modelTag,
  tag,
  user,
} from "../db/schema";
import { type Enqueue, enqueue } from "../queue/boss";
import { getStorage, type Storage } from "../storage/s3";
import { audit } from "./audit";
import { ensureCategory } from "./categories";
import { AppError } from "./errors";
import { enqueueKitRebuilds } from "./kits";
import type {
  CreateModelInput,
  ListModelsQuery,
  UpdateModelInput,
} from "./schemas";
import { toSlug } from "./slug";
import { normalizeTags, setModelTags } from "./tags";
import type { Actor, Page } from "./types";
import { managedModelCondition, visibleModelCondition } from "./visibility";

type ModelStatus = (typeof model.$inferSelect)["status"];

const GET_URL_SECONDS = 300;
const VIEW_URL_SECONDS = 900;
const MAX_INT32 = 2147483647;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ModelDetail = {
  id: string;
  slug: string;
  title: string;
  description: string;
  prompt: string;
  notes: string;
  license: (typeof model.$inferSelect)["license"];
  visibility: (typeof model.$inferSelect)["visibility"];
  status: (typeof model.$inferSelect)["status"];
  owner: { id: string; name: string };
  category: { id: string; slug: string; name: string } | null;
  tags: { slug: string; name: string }[];
  files: {
    id: string;
    kind: (typeof modelFile.$inferSelect)["kind"];
    sizeBytes: number | null;
    sha256: string | null;
    originalName: string | null;
    status: (typeof modelFile.$inferSelect)["status"];
  }[];
  media: {
    id: string;
    role: (typeof modelMedia.$inferSelect)["role"];
    url: string | null;
    width: number | null;
    height: number | null;
    sort: number;
    status: (typeof modelMedia.$inferSelect)["status"];
  }[];
  thumbnailUrl: string | null;
  stats: ModelStats;
  downloadCount: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
};

export type ModelCard = {
  id: string;
  slug: string;
  title: string;
  thumbnailUrl: string | null;
  category: { slug: string; name: string } | null;
  ownerName: string;
  downloadCount: number;
};

export function assertCanWrite(actor: Actor): void {
  if (actor.permission !== "read+write") {
    throw new AppError("forbidden", "This key is read-only.");
  }
}

export function canManage(actor: Actor | null, ownerId: string): boolean {
  return !!actor && (actor.role === "admin" || actor.userId === ownerId);
}

export function idOrSlugCondition(idOrSlug: string): SQL {
  return UUID.test(idOrSlug)
    ? eq(model.id, idOrSlug)
    : eq(model.slug, idOrSlug);
}

/**
 * Loads a model row that the viewer may see. A row that the viewer may not see
 * is reported as `not_found`, so a hidden or draft model leaks no existence.
 */
export async function loadVisibleModel(
  db: Db | Tx,
  viewer: Actor | null,
  idOrSlug: string,
) {
  const [row] = await db
    .select()
    .from(model)
    .where(
      and(
        idOrSlugCondition(idOrSlug),
        or(
          managedModelCondition(viewer),
          visibleModelCondition(viewer, { link: true }),
        ),
      ),
    );
  if (!row) throw new AppError("not_found", "Model not found");
  return row;
}

/**
 * Loads a model that the actor owns or administers, for any key permission.
 * A deleted model counts as missing. A model of another user is `forbidden`.
 */
export async function loadOwnedModel(
  db: Db | Tx,
  actor: Actor,
  idOrSlug: string,
) {
  const [row] = await db
    .select()
    .from(model)
    .where(idOrSlugCondition(idOrSlug));
  if (!row || row.deletedAt) throw new AppError("not_found", "Model not found");
  if (!canManage(actor, row.ownerId)) {
    throw new AppError("forbidden", "Only the owner or an admin can do this");
  }
  return row;
}

/** Loads a model that the actor may edit. A read-only key is `forbidden`. */
export async function loadManagedModel(
  db: Db | Tx,
  actor: Actor,
  idOrSlug: string,
) {
  assertCanWrite(actor);
  return loadOwnedModel(db, actor, idOrSlug);
}

export async function createModel(
  db: Db,
  actor: Actor,
  input: CreateModelInput,
): Promise<ModelDetail> {
  assertCanWrite(actor);
  const tags = input.tags ? normalizeTags(input.tags) : [];
  const categoryRow = input.category
    ? await ensureCategory(db, actor, input.category)
    : null;
  const id = randomUUID();
  const slug = `${toSlug(input.title)}-${id.slice(0, 8)}`;
  await db.insert(model).values({
    id,
    slug,
    ownerId: actor.userId,
    categoryId: categoryRow?.id ?? null,
    title: input.title,
    description: input.description,
    prompt: input.prompt,
    notes: input.notes,
    license: input.license,
    visibility: input.visibility,
    status: "draft",
  });
  if (tags.length > 0) await setModelTags(db, id, input.tags ?? []);
  await audit(db, actor, "model.create", "model", id);
  return getModel(db, actor, id);
}

function tagSlugs(tags: { slug: string }[]): string {
  return tags
    .map((t) => t.slug)
    .sort()
    .join(",");
}

export async function updateModel(
  db: Db,
  actor: Actor,
  idOrSlug: string,
  input: UpdateModelInput,
  deps: { enqueue: Enqueue },
): Promise<ModelDetail> {
  const current = await loadManagedModel(db, actor, idOrSlug);

  const newTags = input.tags ? normalizeTags(input.tags) : null;
  let tagsChanged = false;
  if (newTags) {
    const existing = await db
      .select({ slug: tag.slug })
      .from(modelTag)
      .innerJoin(tag, eq(tag.id, modelTag.tagId))
      .where(eq(modelTag.modelId, current.id));
    tagsChanged = tagSlugs(existing) !== tagSlugs(newTags);
  }
  const searchChanged =
    tagsChanged ||
    (input.title !== undefined && input.title !== current.title) ||
    (input.description !== undefined &&
      input.description !== current.description) ||
    (input.prompt !== undefined && input.prompt !== current.prompt);

  let categoryId: string | null | undefined;
  if (input.category === null) categoryId = null;
  else if (input.category !== undefined) {
    categoryId = (await ensureCategory(db, actor, input.category)).id;
  }

  await db
    .update(model)
    .set({
      title: input.title,
      description: input.description,
      prompt: input.prompt,
      notes: input.notes,
      license: input.license,
      visibility: input.visibility,
      categoryId,
      updatedAt: new Date(),
    })
    .where(eq(model.id, current.id));
  if (input.tags) await setModelTags(db, current.id, input.tags);
  await audit(db, actor, "model.update", "model", current.id);

  if (searchChanged) {
    await deps.enqueue(
      "embed-model",
      { modelId: current.id },
      { singletonKey: current.id },
    );
  }
  await enqueueKitRebuilds(db, deps.enqueue, current.id);
  return getModel(db, actor, current.id);
}

// The default is the shared queue, for callers that do not pass `deps`, such as the report service.
export async function deleteModel(
  db: Db | Tx,
  actor: Actor,
  idOrSlug: string,
  deps: { enqueue: Enqueue } = { enqueue },
): Promise<void> {
  const current = await loadManagedModel(db, actor, idOrSlug);
  await db
    .update(model)
    .set({ deletedAt: new Date() })
    .where(eq(model.id, current.id));
  await audit(db, actor, "model.delete", "model", current.id);
  await enqueueKitRebuilds(db, deps.enqueue, current.id);
}

export async function setModelHidden(
  db: Db | Tx,
  actor: Actor,
  idOrSlug: string,
  hidden: boolean,
  deps: { enqueue: Enqueue } = { enqueue },
): Promise<void> {
  assertCanWrite(actor);
  if (actor.role !== "admin") {
    throw new AppError("forbidden", "Only an admin can hide a model");
  }
  const current = await loadVisibleModel(db, actor, idOrSlug);
  let status: ModelDetail["status"] = "hidden";
  if (!hidden) {
    const [ready] = await db
      .select({ id: modelFile.id })
      .from(modelFile)
      .where(
        and(
          eq(modelFile.modelId, current.id),
          eq(modelFile.kind, "glb"),
          eq(modelFile.status, "ready"),
        ),
      );
    status = ready ? "ready" : "draft";
  }
  await db.update(model).set({ status }).where(eq(model.id, current.id));
  await audit(
    db,
    actor,
    hidden ? "model.hide" : "model.unhide",
    "model",
    current.id,
  );
  await enqueueKitRebuilds(db, deps.enqueue, current.id);
}

function basename(key: string): string {
  return key.slice(key.lastIndexOf("/") + 1);
}

export async function getModel(
  db: Db,
  viewer: Actor | null,
  idOrSlug: string,
): Promise<ModelDetail> {
  const row = await loadVisibleModel(db, viewer, idOrSlug);
  const privileged = canManage(viewer, row.ownerId);

  const [owner] = await db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(eq(user.id, row.ownerId));
  const [categoryRow] = row.categoryId
    ? await db
        .select({ id: category.id, slug: category.slug, name: category.name })
        .from(category)
        .where(eq(category.id, row.categoryId))
    : [];
  const tags = await db
    .select({ slug: tag.slug, name: tag.name })
    .from(modelTag)
    .innerJoin(tag, eq(tag.id, modelTag.tagId))
    .where(eq(modelTag.modelId, row.id))
    .orderBy(asc(tag.name));
  const files = await db
    .select({
      id: modelFile.id,
      kind: modelFile.kind,
      sizeBytes: modelFile.sizeBytes,
      sha256: modelFile.sha256,
      originalName: modelFile.originalName,
      status: modelFile.status,
    })
    .from(modelFile)
    .where(
      privileged
        ? eq(modelFile.modelId, row.id)
        : and(eq(modelFile.modelId, row.id), eq(modelFile.status, "ready")),
    )
    .orderBy(asc(modelFile.kind));
  const mediaRows = await db
    .select()
    .from(modelMedia)
    .where(
      privileged
        ? eq(modelMedia.modelId, row.id)
        : and(eq(modelMedia.modelId, row.id), eq(modelMedia.status, "ready")),
    )
    .orderBy(asc(modelMedia.sort), asc(modelMedia.id));

  const storage = getStorage();
  const media = await Promise.all(
    mediaRows.map(async (m) => ({
      id: m.id,
      role: m.role,
      url:
        m.status === "ready"
          ? await storage.presignGet(
              m.storageKey,
              basename(m.storageKey),
              GET_URL_SECONDS,
            )
          : null,
      width: m.width,
      height: m.height,
      sort: m.sort,
      status: m.status,
    })),
  );
  const thumbnailUrl =
    media.find((m) => m.id === row.thumbnailMediaId)?.url ?? null;

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    prompt: row.prompt,
    notes: row.notes,
    license: row.license,
    visibility: row.visibility,
    status: row.status,
    owner,
    category: categoryRow ?? null,
    tags,
    files,
    media,
    thumbnailUrl,
    stats: row.stats,
    downloadCount: row.downloadCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
  };
}

/**
 * Returns a presigned URL of the ready GLB for the 3D viewer, or null when
 * the model has none. It uses the visibility rules of `getModel` and records
 * no download event.
 */
export async function getModelViewUrl(
  db: Db,
  storage: Storage,
  viewer: Actor | null,
  idOrSlug: string,
): Promise<string | null> {
  const row = await loadVisibleModel(db, viewer, idOrSlug);
  const [file] = await db
    .select({ storageKey: modelFile.storageKey })
    .from(modelFile)
    .where(
      and(
        eq(modelFile.modelId, row.id),
        eq(modelFile.kind, "glb"),
        eq(modelFile.status, "ready"),
      ),
    );
  if (!file) return null;
  return storage.presignGet(
    file.storageKey,
    `${row.slug}.glb`,
    VIEW_URL_SECONDS,
  );
}

type CursorKey = { value: string; id: string };

export function encodeCursor(value: string | number, id: string): string {
  return Buffer.from(JSON.stringify([String(value), id])).toString("base64url");
}

export function decodeCursor(
  cursor: string,
  sort: ListModelsQuery["sort"],
): CursorKey {
  try {
    const [value, id] = JSON.parse(Buffer.from(cursor, "base64url").toString());
    const valueOk =
      typeof value === "string" &&
      (sort === "downloads"
        ? /^\d{1,10}$/.test(value) && Number(value) <= MAX_INT32
        : !Number.isNaN(Date.parse(value)));
    if (valueOk && typeof id === "string" && UUID.test(id)) {
      return { value, id };
    }
  } catch {
    // Falls through to the error below.
  }
  throw new AppError("invalid_input", "Invalid cursor");
}

export async function listModels(
  db: Db,
  viewer: Actor | null,
  query: ListModelsQuery,
): Promise<Page<ModelCard>> {
  const limit = query.limit;
  let ownerId: string | undefined;
  if (query.owner === "me") {
    if (!viewer) throw new AppError("unauthorized", "Authentication required.");
    ownerId = viewer.userId;
  } else ownerId = query.owner;
  // Only the owner listing their own models sees unlisted, draft, and failed ones.
  const ownerView = !!viewer && !!ownerId && viewer.userId === ownerId;

  const conditions: (SQL | undefined)[] = [isNull(model.deletedAt)];
  if (!ownerView) {
    conditions.push(visibleModelCondition(viewer));
  }
  if (ownerId) conditions.push(eq(model.ownerId, ownerId));

  if (query.category) {
    const [cat] = await db
      .select()
      .from(category)
      .where(eq(category.slug, query.category));
    const targetId = cat?.mergedIntoId ?? cat?.id;
    if (!targetId) return { items: [], nextCursor: null };
    conditions.push(eq(model.categoryId, targetId));
  }
  if (query.tag) {
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(modelTag)
          .innerJoin(tag, eq(tag.id, modelTag.tagId))
          .where(
            and(
              eq(modelTag.modelId, model.id),
              eq(tag.slug, toSlug(query.tag)),
            ),
          ),
      ),
    );
  }

  const cursorTs = sql<string>`to_char(${model.createdAt} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
  if (query.cursor) {
    const c = decodeCursor(query.cursor, query.sort);
    conditions.push(
      query.sort === "downloads"
        ? sql`(${model.downloadCount}, ${model.id}) < (${Number(c.value)}::int, ${c.id}::uuid)`
        : sql`(${model.createdAt}, ${model.id}) < (${c.value}::timestamptz, ${c.id}::uuid)`,
    );
  }

  const order =
    query.sort === "downloads"
      ? [desc(model.downloadCount), desc(model.id)]
      : [desc(model.createdAt), desc(model.id)];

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
      cursorTs,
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
    .where(and(...conditions))
    .orderBy(...order)
    .limit(limit + 1);

  const page = rows.slice(0, limit);
  const storage = getStorage();
  const items = await Promise.all(
    page.map(
      async (r): Promise<ModelCard> => ({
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
      }),
    ),
  );
  const last = page[page.length - 1];
  const nextCursor =
    rows.length > limit && last
      ? encodeCursor(
          query.sort === "downloads" ? last.downloadCount : last.cursorTs,
          last.id,
        )
      : null;
  return { items, nextCursor };
}

export type MyModel = {
  id: string;
  slug: string;
  title: string;
  status: ModelDetail["status"];
  visibility: ModelDetail["visibility"];
  updatedAt: Date;
};

const MY_MODELS_MAX_LIMIT = 100;

/** Lists the models of the actor, including unlisted, hidden, and processing ones. */
export async function listMyModels(
  db: Db,
  actor: Actor,
  query: { status?: ModelStatus; cursor?: string; limit?: number },
): Promise<Page<MyModel>> {
  const limit = Math.min(Math.max(query.limit ?? 50, 1), MY_MODELS_MAX_LIMIT);
  const conditions: (SQL | undefined)[] = [
    eq(model.ownerId, actor.userId),
    isNull(model.deletedAt),
    query.status ? eq(model.status, query.status) : undefined,
  ];
  if (query.cursor) {
    const c = decodeCursor(query.cursor, "newest");
    conditions.push(
      sql`(${model.createdAt}, ${model.id}) < (${c.value}::timestamptz, ${c.id}::uuid)`,
    );
  }
  const cursorTs = sql<string>`to_char(${model.createdAt} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
  const rows = await db
    .select({
      id: model.id,
      slug: model.slug,
      title: model.title,
      status: model.status,
      visibility: model.visibility,
      updatedAt: model.updatedAt,
      cursorTs,
    })
    .from(model)
    .where(and(...conditions))
    .orderBy(desc(model.createdAt), desc(model.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map(({ cursorTs: _cursorTs, ...item }) => item),
    nextCursor:
      rows.length > limit && last ? encodeCursor(last.cursorTs, last.id) : null,
  };
}

/** Makes a ready media row of the model its thumbnail. Other rows count as missing. */
export async function setThumbnail(
  db: Db,
  actor: Actor,
  idOrSlug: string,
  mediaId: string,
): Promise<void> {
  const current = await loadManagedModel(db, actor, idOrSlug);
  checkRateLimit("ownerWrite", actor.userId);
  if (actor.apiKeyId) checkRateLimit("ownerWrite", `key:${actor.apiKeyId}`);
  if (!UUID.test(mediaId)) throw new AppError("not_found", "Media not found");
  await db.transaction(async (tx) => {
    // The model lock orders this write against `deleteMedia`, so the id never dangles.
    await tx
      .select({ id: model.id })
      .from(model)
      .where(eq(model.id, current.id))
      .for("update");
    const [media] = await tx
      .select({ id: modelMedia.id })
      .from(modelMedia)
      .where(
        and(
          eq(modelMedia.id, mediaId),
          eq(modelMedia.modelId, current.id),
          eq(modelMedia.status, "ready"),
        ),
      );
    if (!media) throw new AppError("not_found", "Media not found");
    await tx
      .update(model)
      .set({ thumbnailMediaId: media.id, updatedAt: new Date() })
      .where(eq(model.id, current.id));
    await audit(tx, actor, "model.thumbnail", "model", current.id);
  });
}
