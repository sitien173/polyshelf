import { randomUUID } from "node:crypto";
import { and, eq, gt, inArray, like, ne, sql } from "drizzle-orm";
import { getEnv } from "@/lib/env";
import { checkRateLimit } from "../auth/rate-limit";
import type { Db, Tx } from "../db/client";
import {
  auditLog,
  downloadEvent,
  model,
  modelFile,
  modelMedia,
  modelRequest,
  requestMedia,
} from "../db/schema";
import { errorSummary, logger } from "../observability/logger";
import { type Enqueue, enqueue } from "../queue/boss";
import type { Storage } from "../storage/s3";
import { audit } from "./audit";
import { AppError } from "./errors";
import { enqueueKitRebuilds } from "./kits";
import { assertCanWrite, loadManagedModel, loadOwnedModel } from "./models";
import { createRequest, getRequest, type ModelRequest } from "./requests";
import type {
  CreateRequestInput,
  CreateUploadInput,
  RequestImageInput,
  UpdateRequestInput,
} from "./schemas";
import type { Actor } from "./types";

const PUT_SECONDS = 900;
const DAY_MS = 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EXTENSIONS: Record<CreateUploadInput["kind"], string[]> = {
  glb: ["glb"],
  fbx: ["fbx"],
  obj: ["obj"],
  stl: ["stl"],
  usdz: ["usdz"],
  zip: ["zip"],
  image: ["png", "jpg", "jpeg", "webp"],
};

/**
 * Reduces a client filename to a single path segment of safe characters.
 * The result has no separators and no dot runs, so it cannot escape its prefix.
 */
export function safeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/\.{2,}/g, ".")
    .replace(/^[._]+/, "");
  if (!cleaned) return "file";
  const dot = cleaned.lastIndexOf(".");
  if (dot <= 0 || cleaned.length <= 100) return cleaned.slice(-100);
  return cleaned.slice(0, 100 - (cleaned.length - dot)) + cleaned.slice(dot);
}

function sizeCap(kind: CreateUploadInput["kind"]): number {
  const env = getEnv();
  if (kind === "image") return env.MAX_IMAGE_BYTES;
  if (kind === "glb") return env.MAX_GLB_BYTES;
  return env.MAX_EXTRA_FILE_BYTES;
}

export async function createUpload(
  db: Db,
  storage: Storage,
  actor: Actor,
  modelIdOrSlug: string,
  input: CreateUploadInput,
): Promise<{
  uploadId: string;
  target: "file" | "media";
  uploadUrl: string;
  method: "PUT";
  headers: Record<string, string>;
  expiresAt: string;
}> {
  const current = await loadManagedModel(db, actor, modelIdOrSlug);
  const env = getEnv();

  const filename = safeFilename(input.filename);
  const extension = filename.slice(filename.lastIndexOf(".") + 1).toLowerCase();
  if (!EXTENSIONS[input.kind].includes(extension)) {
    throw new AppError(
      "invalid_input",
      `A ${input.kind} upload needs a .${EXTENSIONS[input.kind].join(" or .")} filename`,
    );
  }
  if (
    input.kind === "image" &&
    !/^image\/(png|jpeg|webp)$/.test(input.contentType)
  ) {
    throw new AppError("invalid_input", "Images must be PNG, JPEG, or WebP");
  }
  if (input.sizeBytes > sizeCap(input.kind)) {
    throw new AppError(
      "payload_too_large",
      "The file is larger than the limit",
    );
  }

  checkRateLimit("upload", actor.userId);
  if (actor.apiKeyId) checkRateLimit("upload", `key:${actor.apiKeyId}`);

  const target = input.kind === "image" ? "media" : "file";
  const uploadId = await db.transaction(async (tx) => {
    // The per-user lock makes the daily count and the audit insert one step, so
    // concurrent calls of one user cannot pass the cap together.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`upload:${actor.userId}`}))`,
    );
    const [{ count: recent }] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.actorUserId, actor.userId),
          eq(auditLog.action, "upload.create"),
          gt(auditLog.createdAt, new Date(Date.now() - DAY_MS)),
        ),
      );
    if (recent >= env.USER_DAILY_UPLOADS) {
      throw new AppError("rate_limited", "Daily upload limit reached");
    }

    // Serializes concurrent uploads to one model, so one row per kind stays unique.
    await tx
      .select({ id: model.id })
      .from(model)
      .where(eq(model.id, current.id))
      .for("update");

    if (input.kind === "image") {
      const id = randomUUID();
      await assertStorageRoom(tx, actor.userId, input.sizeBytes, null);
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(modelMedia)
        .where(eq(modelMedia.modelId, current.id));
      await tx.insert(modelMedia).values({
        id,
        modelId: current.id,
        role: input.role ?? "gallery",
        storageKey: `staging/${current.id}/${id}/${filename}`,
        sort: count,
        sizeBytes: input.sizeBytes,
        status: "pending",
      });
      await audit(tx, actor, "upload.create", "upload", id);
      return id;
    }

    // A replacement is a separate pending row. The ready row stays in place and
    // downloadable until `promoteValidatedFile` swaps them after validation.
    // A repeated upload of one kind replaces the open (pending or rejected) row
    // with a new row. The new file id keeps the final keys of concurrent workers apart.
    const [open] = await tx
      .select({ id: modelFile.id })
      .from(modelFile)
      .where(
        and(
          eq(modelFile.modelId, current.id),
          eq(modelFile.kind, input.kind),
          ne(modelFile.status, "ready"),
        ),
      );
    const id = randomUUID();
    await assertStorageRoom(
      tx,
      actor.userId,
      input.sizeBytes,
      open?.id ?? null,
    );
    const values = {
      storageKey: `staging/${current.id}/${id}/${filename}`,
      sizeBytes: input.sizeBytes,
      sha256: null,
      originalName: input.filename.split(/[\\/]/).pop() ?? filename,
      status: "pending" as const,
      validationReport: null,
    };
    // A job for the old row finds no row and stops. Cleanup removes its staging object.
    if (open) await tx.delete(modelFile).where(eq(modelFile.id, open.id));
    await tx
      .insert(modelFile)
      .values({ id, modelId: current.id, kind: input.kind, ...values });
    await audit(tx, actor, "upload.create", "upload", id);
    return id;
  });

  const key = `staging/${current.id}/${uploadId}/${filename}`;
  const uploadUrl = await storage.presignPut(
    key,
    input.contentType,
    PUT_SECONDS,
  );
  return {
    uploadId,
    target,
    uploadUrl,
    method: "PUT",
    headers: { "Content-Type": input.contentType },
    expiresAt: new Date(Date.now() + PUT_SECONDS * 1000).toISOString(),
  };
}

type Executor = Pick<Db, "select">;

/** Counts file and media bytes of every model the user owns. Rejected rows are free. */
async function assertStorageRoom(
  db: Executor,
  userId: string,
  addBytes: number,
  replacingFileId: string | null,
): Promise<void> {
  const total = (
    column:
      | typeof modelFile.sizeBytes
      | typeof modelMedia.sizeBytes
      | typeof requestMedia.sizeBytes,
  ) => sql<number>`coalesce(sum(${column}), 0)::bigint`.mapWith(Number);
  const [files] = await db
    .select({ used: total(modelFile.sizeBytes) })
    .from(modelFile)
    .innerJoin(model, eq(model.id, modelFile.modelId))
    .where(
      and(
        eq(model.ownerId, userId),
        ne(modelFile.status, "rejected"),
        replacingFileId ? ne(modelFile.id, replacingFileId) : undefined,
      ),
    );
  const [media] = await db
    .select({ used: total(modelMedia.sizeBytes) })
    .from(modelMedia)
    .innerJoin(model, eq(model.id, modelMedia.modelId))
    .where(and(eq(model.ownerId, userId), ne(modelMedia.status, "rejected")));
  const [requestImages] = await db
    .select({ used: total(requestMedia.sizeBytes) })
    .from(requestMedia)
    .innerJoin(modelRequest, eq(modelRequest.id, requestMedia.requestId))
    .where(
      and(
        eq(modelRequest.requesterId, userId),
        ne(requestMedia.status, "rejected"),
      ),
    );
  if (
    files.used + media.used + requestImages.used + addBytes >
    getEnv().USER_STORAGE_CAP_BYTES
  ) {
    throw new AppError("payload_too_large", "Storage limit reached");
  }
}

export async function completeUpload(
  db: Db,
  storage: Storage,
  actor: Actor,
  modelIdOrSlug: string,
  uploadId: string,
  deps: { enqueue: Enqueue },
): Promise<{ status: "processing" }> {
  const current = await loadManagedModel(db, actor, modelIdOrSlug);
  if (!UUID.test(uploadId)) throw new AppError("not_found", "Upload not found");

  const [file] = await db
    .select()
    .from(modelFile)
    .where(and(eq(modelFile.id, uploadId), eq(modelFile.modelId, current.id)));
  const [media] = file
    ? []
    : await db
        .select()
        .from(modelMedia)
        .where(
          and(eq(modelMedia.id, uploadId), eq(modelMedia.modelId, current.id)),
        );
  const row = file ?? media;
  if (!row) throw new AppError("not_found", "Upload not found");
  if (row.status !== "pending" || !row.storageKey.startsWith("staging/")) {
    throw new AppError("conflict", "This upload is already complete");
  }

  const target = file ? "file" : "media";
  const head = await storage.head(row.storageKey);
  if (!head) throw new AppError("invalid_input", "No file was uploaded");

  const cap = file ? sizeCap(file.kind) : getEnv().MAX_IMAGE_BYTES;
  const declared = row.sizeBytes ?? cap;
  if (head.size > declared || head.size > cap) {
    await storage.remove(row.storageKey);
    if (file) {
      await db
        .update(modelFile)
        .set({ status: "rejected" })
        .where(eq(modelFile.id, file.id));
    } else {
      await db
        .update(modelMedia)
        .set({ status: "rejected" })
        .where(eq(modelMedia.id, uploadId));
    }
    throw new AppError("payload_too_large", "The uploaded file is too large");
  }

  // The model lock is the one that `deleteFile` takes. The upload row is read
  // again under it, so a delete in between ends the call before any change.
  await db.transaction(async (tx) => {
    await tx
      .select({ id: model.id })
      .from(model)
      .where(eq(model.id, current.id))
      .for("update");
    if (media) {
      const [updated] = await tx
        .update(modelMedia)
        .set({ sizeBytes: head.size })
        .where(
          and(
            eq(modelMedia.id, media.id),
            eq(modelMedia.modelId, current.id),
            eq(modelMedia.status, "pending"),
          ),
        )
        .returning({ id: modelMedia.id });
      if (!updated) throw new AppError("not_found", "Upload not found");
    }
    if (file) {
      const [updated] = await tx
        .update(modelFile)
        .set({ sizeBytes: head.size })
        .where(
          and(
            eq(modelFile.id, file.id),
            eq(modelFile.modelId, current.id),
            eq(modelFile.status, "pending"),
          ),
        )
        .returning({ id: modelFile.id });
      if (!updated) throw new AppError("not_found", "Upload not found");
      if (file.kind === "glb") {
        // A model with a ready GLB stays ready while a replacement validates.
        const [readyGlb] = await tx
          .select({ id: modelFile.id })
          .from(modelFile)
          .where(
            and(
              eq(modelFile.modelId, current.id),
              eq(modelFile.kind, "glb"),
              eq(modelFile.status, "ready"),
            ),
          );
        if (!readyGlb) {
          await tx
            .update(model)
            .set({ status: "processing" })
            .where(and(eq(model.id, current.id), ne(model.status, "hidden")));
        }
      }
    }
    await audit(tx, actor, "upload.complete", "upload", uploadId);
  });
  await deps.enqueue(
    "validate-upload",
    { modelId: current.id, uploadId, target },
    { singletonKey: uploadId },
  );
  return { status: "processing" };
}

/**
 * Makes a validated pending file the ready file of its model and kind. In one
 * transaction it deletes the old ready row and marks the given row ready. It
 * returns the old storage key, so the caller can delete that object. Download
 * events of the old row move to the new row, so the history stays. When
 * `expectedStorageKey` is given, the row must still be pending with that key,
 * else the call throws `conflict`.
 * With `deps`, it queues the kit rebuilds after the commit. The worker passes none,
 * because its final key and the model status change after this call.
 */
export async function promoteValidatedFile(
  db: Db,
  fileId: string,
  expectedStorageKey?: string,
  deps?: { enqueue: Enqueue },
): Promise<{ replacedStorageKey: string | null }> {
  const promoted = await db.transaction(async (tx) => {
    const [file] = await tx
      .select()
      .from(modelFile)
      .where(eq(modelFile.id, fileId));
    if (!file) throw new AppError("not_found", "File not found");
    await tx
      .select({ id: model.id })
      .from(model)
      .where(eq(model.id, file.modelId))
      .for("update");
    const [old] = await tx
      .select()
      .from(modelFile)
      .where(
        and(
          eq(modelFile.modelId, file.modelId),
          eq(modelFile.kind, file.kind),
          eq(modelFile.status, "ready"),
          ne(modelFile.id, file.id),
        ),
      );
    if (old) {
      await tx
        .update(downloadEvent)
        .set({ fileId: file.id })
        .where(eq(downloadEvent.fileId, old.id));
      await tx.delete(modelFile).where(eq(modelFile.id, old.id));
    }
    // A new createUpload can reuse this row and change its storage key while the
    // worker validates. The key check then fails, and the transaction rolls back.
    const [claimed] = await tx
      .update(modelFile)
      .set({ status: "ready" })
      .where(
        and(
          eq(modelFile.id, file.id),
          eq(modelFile.status, "pending"),
          expectedStorageKey === undefined
            ? undefined
            : eq(modelFile.storageKey, expectedStorageKey),
        ),
      )
      .returning({ id: modelFile.id });
    if (!claimed) {
      throw new AppError("conflict", "The file changed during validation");
    }
    return {
      modelId: file.modelId,
      replacedStorageKey: old?.storageKey ?? null,
    };
  });
  if (deps) await enqueueKitRebuilds(db, deps.enqueue, promoted.modelId);
  return { replacedStorageKey: promoted.replacedStorageKey };
}

export type UploadStatus = {
  status: "pending" | "ready" | "rejected";
  kind: CreateUploadInput["kind"];
  role: "reference" | "gallery" | "thumbnail" | null;
  validationReport: unknown;
};

/** Reads the state of one upload for the owner or an admin, with any key permission. It returns no storage key. */
export async function getUploadStatus(
  db: Db,
  actor: Actor,
  modelIdOrSlug: string,
  uploadId: string,
): Promise<UploadStatus> {
  const current = await loadOwnedModel(db, actor, modelIdOrSlug);
  if (!UUID.test(uploadId)) throw new AppError("not_found", "Upload not found");
  const [file] = await db
    .select({
      status: modelFile.status,
      kind: modelFile.kind,
      validationReport: modelFile.validationReport,
    })
    .from(modelFile)
    .where(and(eq(modelFile.id, uploadId), eq(modelFile.modelId, current.id)));
  if (file) return { ...file, role: null };
  const [media] = await db
    .select({ status: modelMedia.status, role: modelMedia.role })
    .from(modelMedia)
    .where(
      and(eq(modelMedia.id, uploadId), eq(modelMedia.modelId, current.id)),
    );
  if (!media) throw new AppError("not_found", "Upload not found");
  return { ...media, kind: "image", validationReport: null };
}

/** Removes an object after the database change committed. A failure is logged, not thrown. */
async function removeObject(storage: Storage, key: string): Promise<void> {
  try {
    await storage.remove(key);
  } catch (err) {
    logger.error({ err: errorSummary(err) }, "object removal failed");
  }
}

/**
 * Deletes a file row of a model the actor manages. If it was the last ready
 * GLB of a ready model, the model returns to draft. The object goes after commit.
 */
export async function deleteFile(
  db: Db,
  storage: Storage,
  actor: Actor,
  idOrSlug: string,
  fileId: string,
  deps: { enqueue: Enqueue } = { enqueue },
): Promise<void> {
  const current = await loadManagedModel(db, actor, idOrSlug);
  checkRateLimit("ownerWrite", actor.userId);
  if (actor.apiKeyId) checkRateLimit("ownerWrite", `key:${actor.apiKeyId}`);
  if (!UUID.test(fileId)) throw new AppError("not_found", "File not found");
  const storageKey = await db.transaction(async (tx) => {
    // The row lock keeps the ready GLB check exact against a concurrent promote.
    await tx
      .select({ id: model.id })
      .from(model)
      .where(eq(model.id, current.id))
      .for("update");
    const [file] = await tx
      .delete(modelFile)
      .where(and(eq(modelFile.id, fileId), eq(modelFile.modelId, current.id)))
      .returning();
    if (!file) throw new AppError("not_found", "File not found");
    if (file.kind === "glb") {
      // A model without a ready GLB cannot stay ready or processing. A hidden one stays hidden.
      const [otherReady] = await tx
        .select({ id: modelFile.id })
        .from(modelFile)
        .where(
          and(
            eq(modelFile.modelId, current.id),
            eq(modelFile.kind, "glb"),
            eq(modelFile.status, "ready"),
          ),
        );
      if (!otherReady) {
        await tx
          .update(model)
          .set({ status: "draft", updatedAt: new Date() })
          .where(
            and(
              eq(model.id, current.id),
              inArray(model.status, ["ready", "processing"]),
            ),
          );
      }
    }
    await audit(tx, actor, "file.delete", "file", file.id);
    return file.storageKey;
  });
  await removeObject(storage, storageKey);
  await enqueueKitRebuilds(db, deps.enqueue, current.id);
}

/** Deletes a media row of a model the actor manages. It clears the thumbnail when needed. */
export async function deleteMedia(
  db: Db,
  storage: Storage,
  actor: Actor,
  idOrSlug: string,
  mediaId: string,
): Promise<void> {
  const current = await loadManagedModel(db, actor, idOrSlug);
  checkRateLimit("ownerWrite", actor.userId);
  if (actor.apiKeyId) checkRateLimit("ownerWrite", `key:${actor.apiKeyId}`);
  if (!UUID.test(mediaId)) throw new AppError("not_found", "Media not found");
  const storageKey = await db.transaction(async (tx) => {
    // The model lock orders this delete against `setThumbnail`.
    await tx
      .select({ id: model.id })
      .from(model)
      .where(eq(model.id, current.id))
      .for("update");
    const [media] = await tx
      .delete(modelMedia)
      .where(
        and(eq(modelMedia.id, mediaId), eq(modelMedia.modelId, current.id)),
      )
      .returning();
    if (!media) throw new AppError("not_found", "Media not found");
    await tx
      .update(model)
      .set({ thumbnailMediaId: null, updatedAt: new Date() })
      .where(
        and(eq(model.id, current.id), eq(model.thumbnailMediaId, media.id)),
      );
    await audit(tx, actor, "media.delete", "media", media.id);
    return media.storageKey;
  });
  await removeObject(storage, storageKey);
}

const MAX_REQUEST_IMAGES = 5;

type PendingUpload = { uploadId: string; key: string; contentType: string };
type RequestUpload = { uploadId: string; url: string; expiresAt: string };

/** Checks name, type, and size of each image. It runs before any lock or row. */
function checkRequestImages(files: RequestImageInput[]): void {
  for (const file of files) {
    const filename = safeFilename(file.filename);
    const extension = filename.slice(filename.lastIndexOf(".") + 1);
    if (!EXTENSIONS.image.includes(extension.toLowerCase())) {
      throw new AppError(
        "invalid_input",
        `An image needs a .${EXTENSIONS.image.join(" or .")} filename`,
      );
    }
    if (!/^image\/(png|jpeg|webp)$/.test(file.contentType)) {
      throw new AppError("invalid_input", "Images must be PNG, JPEG, or WebP");
    }
    if (file.sizeBytes > sizeCap("image")) {
      throw new AppError(
        "payload_too_large",
        "The file is larger than the limit",
      );
    }
  }
}

/**
 * Takes the locks of a request in one fixed order: the user lock, the request
 * lock, then the row lock. Every request write path calls it before any update,
 * so two paths cannot wait on each other. It returns the locked open request.
 */
async function lockRequest(
  tx: Tx,
  actor: Actor,
  requestId: string,
): Promise<ModelRequest> {
  if (!UUID.test(requestId))
    throw new AppError("not_found", "Request not found");
  // The user lock keeps the daily count exact. The request lock keeps the image count exact.
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`upload:${actor.userId}`}))`,
  );
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`request-media:${requestId}`}))`,
  );
  const [request] = await tx
    .select()
    .from(modelRequest)
    .where(eq(modelRequest.id, requestId))
    .for("update");
  if (!request) throw new AppError("not_found", "Request not found");
  if (request.requesterId !== actor.userId) {
    throw new AppError("forbidden", "Only the requester can do this");
  }
  if (request.status !== "open") {
    throw new AppError("conflict", "Request is not open");
  }
  return request;
}

/**
 * Adds pending image rows to a locked request. The count check makes the cap of
 * 5 hold for concurrent calls. A failed check throws before any row exists.
 */
async function reserveRequestImages(
  tx: Tx,
  actor: Actor,
  request: ModelRequest,
  files: RequestImageInput[],
): Promise<PendingUpload[]> {
  checkRequestImages(files);
  checkRateLimit("requestUpload", actor.userId);
  if (actor.apiKeyId) checkRateLimit("requestUpload", `key:${actor.apiKeyId}`);
  const requestId = request.id;
  const env = getEnv();

  const [{ count: existing }] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(requestMedia)
    .where(
      and(
        eq(requestMedia.requestId, requestId),
        ne(requestMedia.status, "rejected"),
      ),
    );
  if (existing + files.length > MAX_REQUEST_IMAGES) {
    throw new AppError(
      "invalid_input",
      `A request holds at most ${MAX_REQUEST_IMAGES} images`,
    );
  }
  const [{ count: recent }] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.actorUserId, actor.userId),
        eq(auditLog.action, "upload.create"),
        gt(auditLog.createdAt, new Date(Date.now() - DAY_MS)),
      ),
    );
  if (recent + files.length > env.USER_DAILY_UPLOADS) {
    throw new AppError("rate_limited", "Daily upload limit reached");
  }
  await assertStorageRoom(
    tx,
    actor.userId,
    files.reduce((sum, f) => sum + f.sizeBytes, 0),
    null,
  );

  const pending: PendingUpload[] = [];
  for (const [i, file] of files.entries()) {
    const id = randomUUID();
    const key = `staging/requests/${requestId}/${id}/${safeFilename(file.filename)}`;
    await tx.insert(requestMedia).values({
      id,
      requestId,
      storageKey: key,
      sizeBytes: file.sizeBytes,
      sort: existing + i,
      status: "pending",
    });
    await audit(tx, actor, "upload.create", "upload", id);
    pending.push({ uploadId: id, key, contentType: file.contentType });
  }
  return pending;
}

/** Signs the PUT URLs. It is a local computation, so it runs inside the transaction. */
async function presignRequestUploads(
  storage: Storage,
  pending: PendingUpload[],
): Promise<RequestUpload[]> {
  const expiresAt = new Date(Date.now() + PUT_SECONDS * 1000).toISOString();
  return Promise.all(
    pending.map(async (p) => ({
      uploadId: p.uploadId,
      url: await storage.presignPut(p.key, p.contentType, PUT_SECONDS),
      expiresAt,
    })),
  );
}

/** Reserves images on a locked request and signs them. A failure rolls back the transaction. */
async function reserveAndPresign(
  tx: Tx,
  storage: Storage,
  actor: Actor,
  request: ModelRequest,
  files: RequestImageInput[],
): Promise<RequestUpload[]> {
  if (files.length === 0) return [];
  const pending = await reserveRequestImages(tx, actor, request, files);
  return presignRequestUploads(storage, pending);
}

export async function createRequestUpload(
  db: Db,
  storage: Storage,
  actor: Actor,
  requestId: string,
  file: RequestImageInput,
): Promise<RequestUpload> {
  assertCanWrite(actor);
  checkRequestImages([file]);
  return db.transaction(async (tx) => {
    const request = await lockRequest(tx, actor, requestId);
    return (await reserveAndPresign(tx, storage, actor, request, [file]))[0];
  });
}

/** Creates a request, its image rows, and their URLs in one transaction. */
export async function createRequestWithImages(
  db: Db,
  storage: Storage,
  actor: Actor,
  input: CreateRequestInput,
): Promise<{ request: ModelRequest; uploads: RequestUpload[] }> {
  assertCanWrite(actor);
  const { images = [], ...fields } = input;
  checkRequestImages(images);
  if (images.length === 0) {
    return { request: await createRequest(db, actor, fields), uploads: [] };
  }
  return db.transaction(async (tx) => {
    const request = await createRequest(tx, actor, fields);
    const locked = await lockRequest(tx, actor, request.id);
    return {
      request,
      uploads: await reserveAndPresign(tx, storage, actor, locked, images),
    };
  });
}

/** Applies the text changes to a locked request and audits them without the note. */
async function applyRequestText(
  tx: Tx,
  actor: Actor,
  current: ModelRequest,
  input: Omit<UpdateRequestInput, "images">,
): Promise<ModelRequest> {
  const title = input.title?.trim();
  if (input.title !== undefined && !title) {
    throw new AppError("invalid_input", "A title is required");
  }
  const changes = {
    ...(title ? { title } : {}),
    ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
    ...(input.note !== undefined ? { note: input.note } : {}),
  };
  if (Object.keys(changes).length === 0) return current;
  const [updated] = await tx
    .update(modelRequest)
    .set(changes)
    .where(eq(modelRequest.id, current.id))
    .returning();
  await audit(tx, actor, "request.update", "request", current.id);
  return updated;
}

/**
 * Edits the text and adds images of an open request of the actor, in one
 * transaction. A failed check changes nothing. Only the requester can call it.
 */
export async function updateRequest(
  db: Db,
  storage: Storage,
  actor: Actor,
  id: string,
  input: UpdateRequestInput,
): Promise<{ request: ModelRequest; uploads: RequestUpload[] }> {
  assertCanWrite(actor);
  checkRateLimit("requestUpdate", actor.userId);
  if (actor.apiKeyId) checkRateLimit("requestUpdate", `key:${actor.apiKeyId}`);
  const { images = [], ...fields } = input;
  checkRequestImages(images);
  return db.transaction(async (tx) => {
    const current = await lockRequest(tx, actor, id);
    const request = await applyRequestText(tx, actor, current, fields);
    return {
      request,
      uploads: await reserveAndPresign(tx, storage, actor, current, images),
    };
  });
}

/** Starts validation of a request image after the client sent the file. */
export async function completeRequestUpload(
  db: Db,
  actor: Actor,
  requestId: string,
  uploadId: string,
  enqueue: Enqueue,
): Promise<UploadStatus> {
  assertCanWrite(actor);
  const request = await getRequest(db, requestId);
  if (request.requesterId !== actor.userId) {
    throw new AppError("forbidden", "Only the requester can do this");
  }
  if (!UUID.test(uploadId)) throw new AppError("not_found", "Upload not found");
  const [row] = await db
    .select()
    .from(requestMedia)
    .where(
      and(
        eq(requestMedia.id, uploadId),
        eq(requestMedia.requestId, request.id),
      ),
    );
  if (!row) throw new AppError("not_found", "Upload not found");
  if (row.status !== "pending" || !row.storageKey.startsWith("staging/")) {
    throw new AppError("conflict", "This upload is already complete");
  }
  if (request.status !== "open") {
    throw new AppError("conflict", "Request is not open");
  }
  // A pending row may be completed again, claimed or not, so a retry recovers
  // from a failed enqueue. The UPDATE renews the claim. Cleanup deletes with the
  // same row lock, so either the claim or the expiry wins, never both. The audit
  // row commits with the claim. A duplicate validation is safe, because each
  // attempt writes its own object key.
  const claimed = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(requestMedia)
      .set({ completedAt: new Date() })
      .where(
        and(
          eq(requestMedia.id, uploadId),
          eq(requestMedia.requestId, request.id),
          eq(requestMedia.status, "pending"),
          like(requestMedia.storageKey, "staging/%"),
        ),
      )
      .returning({ id: requestMedia.id });
    if (row) await audit(tx, actor, "upload.complete", "upload", uploadId);
    return Boolean(row);
  });
  if (!claimed) {
    const [still] = await db
      .select({ id: requestMedia.id })
      .from(requestMedia)
      .where(eq(requestMedia.id, uploadId));
    throw still
      ? new AppError("conflict", "This upload is already complete")
      : new AppError("not_found", "Upload not found");
  }
  await enqueue(
    "validate-upload",
    { requestId: request.id, uploadId, target: "request_media" },
    { singletonKey: uploadId },
  );
  return {
    status: "pending",
    kind: "image",
    role: null,
    validationReport: null,
  };
}
