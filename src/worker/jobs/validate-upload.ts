import { createHash, randomUUID } from "node:crypto";
import { and, eq, exists, isNotNull, isNull, sql } from "drizzle-orm";
import { getEnv } from "@/lib/env";
import type { Db } from "@/server/db/client";
import {
  model,
  modelFile,
  modelMedia,
  requestMedia,
  type ModelStats as StoredStats,
} from "@/server/db/schema";
import { errorSummary, logger } from "@/server/observability/logger";
import type { Enqueue } from "@/server/queue/boss";
import type { JobPayloads } from "@/server/queue/jobs";
import { AppError } from "@/server/services/errors";
import { promoteValidatedFile } from "@/server/services/files";
import { enqueueKitRebuilds } from "@/server/services/kits";
import { ObjectTooLargeError, type Storage } from "@/server/storage/s3";
import { sniffFile } from "../files/sniff";
import { glbStats } from "../glb/stats";
import { validateGlb } from "../glb/validate";
import { reencodeImage } from "../images";

type Deps = { db: Db; storage: Storage; enqueue: Enqueue };
type Payload = JobPayloads["validate-upload"];
type ModelPayload = Extract<Payload, { modelId: string }>;
type RequestPayload = Extract<Payload, { requestId: string }>;
/** The pg-boss attempt. Without it, the call counts as the last attempt. */
export type Attempt = { retryCount: number; retryLimit: number };

/**
 * A transient error (S3 or network) goes back to pg-boss while a retry is left.
 * The upload is rejected only after the last retry.
 */
function rethrowUnlessLast(error: unknown, attempt?: Attempt): void {
  if (!(error instanceof Rejection) && attempt) {
    if (attempt.retryCount < attempt.retryLimit) throw error;
  }
}

const GLB_LIMITS = { maxTextureSize: 8192, maxVertices: 5_000_000 };
const SNIFF_BYTES = 512;

/** A reason to reject the upload. The message goes into the validation report. */
class Rejection extends Error {}

function sizeCap(kind: string): number {
  const env = getEnv();
  if (kind === "image") return env.MAX_IMAGE_BYTES;
  if (kind === "glb") return env.MAX_GLB_BYTES;
  return env.MAX_EXTRA_FILE_BYTES;
}

/**
 * Reads the staged object. The size check uses the object head, so an object
 * above the cap is never loaded into memory.
 */
async function loadStaged(
  storage: Storage,
  key: string,
  kind: string,
  declared: number | null,
): Promise<Buffer> {
  const head = await storage.head(key);
  if (!head) throw new Rejection("The uploaded object does not exist");
  const cap = sizeCap(kind);
  if (head.size > cap || (declared !== null && head.size > declared)) {
    throw new Rejection(
      "The uploaded object is larger than the declared size or the limit",
    );
  }
  try {
    return await storage.getBuffer(key, cap);
  } catch (error) {
    // The object grew after the head request.
    if (error instanceof ObjectTooLargeError) {
      throw new Rejection("The uploaded object is larger than the limit");
    }
    throw error;
  }
}

async function removeQuietly(storage: Storage, key: string): Promise<void> {
  try {
    await storage.remove(key);
  } catch (error) {
    logger.error({ key, err: errorSummary(error) }, "Could not remove object");
  }
}

export async function validateUpload(
  deps: Deps,
  payload: Payload,
  attempt?: Attempt,
): Promise<void> {
  if (payload.target === "request_media") {
    return validateRequestMedia(deps, payload, attempt);
  }
  if (payload.target === "media") return validateMedia(deps, payload, attempt);
  return validateFile(deps, payload, attempt);
}

async function hasReadyGlb(db: Db, modelId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: modelFile.id })
    .from(modelFile)
    .where(
      and(
        eq(modelFile.modelId, modelId),
        eq(modelFile.kind, "glb"),
        eq(modelFile.status, "ready"),
      ),
    );
  return Boolean(row);
}

async function validateFile(
  deps: Deps,
  payload: ModelPayload,
  attempt?: Attempt,
): Promise<void> {
  const { db, storage, enqueue } = deps;
  const [file] = await db
    .select()
    .from(modelFile)
    .where(
      and(
        eq(modelFile.id, payload.uploadId),
        eq(modelFile.modelId, payload.modelId),
      ),
    );
  // A repeated or stale job finds nothing to do.
  if (file?.status !== "pending") return;
  if (!file.storageKey.startsWith("staging/")) return;
  const stagingKey = file.storageKey;
  const filename = stagingKey.slice(stagingKey.lastIndexOf("/") + 1);

  let buf: Buffer;
  let report: Record<string, unknown> = { reasons: [] };
  let stats: ReturnType<typeof storedStats> | undefined;
  try {
    buf = await loadStaged(storage, stagingKey, file.kind, file.sizeBytes);
    const sniff = sniffFile(
      file.kind,
      filename,
      buf.subarray(0, SNIFF_BYTES),
      buf.length,
    );
    if (!sniff.ok) throw new Rejection(sniff.reason ?? "The file is invalid");
    if (file.kind === "glb") {
      const result = await validateGlb(buf, GLB_LIMITS);
      report = result.report;
      if (!result.ok) throw new Rejection(result.report.reasons.join("; "));
      stats = storedStats(await glbStats(buf));
    }
  } catch (error) {
    rethrowUnlessLast(error, attempt);
    const reasons =
      error instanceof Rejection
        ? [error.message]
        : [`Processing failed: ${String(error)}`];
    if (!(error instanceof Rejection))
      logger.error({ err: errorSummary(error) }, "validate-upload failed");
    const known = report.reasons as string[];
    const rejectedReport = {
      ...report,
      reasons: known.length ? known : reasons,
    };
    const [rejected] = await db
      .update(modelFile)
      .set({ status: "rejected", validationReport: rejectedReport })
      .where(
        and(
          eq(modelFile.id, file.id),
          eq(modelFile.status, "pending"),
          eq(modelFile.storageKey, stagingKey),
        ),
      )
      .returning({ id: modelFile.id });
    // A new upload that reused the row keeps its own state and staging object.
    if (!rejected) return;
    // A model with a ready GLB stays ready when a replacement fails.
    if (file.kind === "glb" && !(await hasReadyGlb(db, file.modelId))) {
      await db
        .update(model)
        .set({ status: "failed" })
        .where(eq(model.id, file.modelId));
    }
    await removeQuietly(storage, stagingKey);
    return;
  }

  const extension = filename.slice(filename.lastIndexOf(".") + 1).toLowerCase();
  // The file id in the key keeps a replacement apart from the ready object it replaces.
  const destination = `models/${file.modelId}/${file.id}.${extension}`;
  const contentType =
    file.kind === "glb" ? "model/gltf-binary" : "application/octet-stream";
  const sha256 = createHash("sha256").update(buf).digest("hex");

  // The guarded update keeps the row pending and fails when a new upload took it.
  const [claimed] = await db
    .update(modelFile)
    .set({
      sha256,
      sizeBytes: buf.length,
      validationReport: report,
    })
    .where(
      and(
        eq(modelFile.id, file.id),
        eq(modelFile.status, "pending"),
        eq(modelFile.storageKey, stagingKey),
      ),
    )
    .returning({ id: modelFile.id });
  if (!claimed) return;

  let replacedStorageKey: string | null;
  try {
    await storage.put(destination, buf, contentType);
    replacedStorageKey = (await promoteValidatedFile(db, file.id, stagingKey))
      .replacedStorageKey;
  } catch (error) {
    // The final object has no ready row, so remove it. The old ready object stays.
    await removeQuietly(storage, destination);
    // A conflict or a missing row means a new upload replaced the row, and that upload has its own job.
    if (
      error instanceof AppError &&
      (error.code === "conflict" || error.code === "not_found")
    ) {
      return;
    }
    rethrowUnlessLast(error, attempt);
    logger.error({ err: errorSummary(error) }, "validate-upload failed");
    await db
      .update(modelFile)
      .set({
        status: "rejected",
        validationReport: {
          ...report,
          reasons: [`Processing failed: ${String(error)}`],
        },
      })
      .where(and(eq(modelFile.id, file.id), eq(modelFile.status, "pending")));
    if (file.kind === "glb" && !(await hasReadyGlb(db, file.modelId))) {
      await db
        .update(model)
        .set({ status: "failed" })
        .where(eq(model.id, file.modelId));
    }
    return;
  }

  // The row is ready. If these steps fail, it keeps the staging key, and the
  // object stays because cleanup skips keys that a ready row uses.
  let keyStored = false;
  try {
    const [stored] = await db
      .update(modelFile)
      .set({ storageKey: destination })
      .where(eq(modelFile.id, file.id))
      .returning({ id: modelFile.id });
    // A concurrent delete leaves no row to point to the final object.
    keyStored = Boolean(stored);
    await removeQuietly(storage, stagingKey);
    if (replacedStorageKey) {
      await removeQuietly(storage, replacedStorageKey);
    }
  } catch (error) {
    logger.error({ err: errorSummary(error) }, "validate-upload failed");
  }

  // The kit hook runs after the final key is stored and, for a GLB, after the model status update returned a row.
  // A failed queue call for the thumbnail or the embedding cannot block it.
  const queueKitRebuilds = () => enqueueKitRebuilds(db, enqueue, file.modelId);
  if (file.kind !== "glb") {
    if (keyStored) await queueKitRebuilds();
    return;
  }
  if (!stats) return;
  const [row] = await db
    .select({
      status: model.status,
      thumbnailMediaId: model.thumbnailMediaId,
    })
    .from(model)
    .where(eq(model.id, file.modelId));
  if (!row) return;
  // The model lock and the exists check make one step. A delete of the GLB
  // after promotion then leaves no ready model without a GLB.
  const published = await db.transaction(async (tx) => {
    await tx
      .select({ id: model.id })
      .from(model)
      .where(eq(model.id, file.modelId))
      .for("update");
    return (
      tx
        .update(model)
        // The CASE keeps `hidden` in SQL, so an admin hide after the read above stays.
        .set({
          stats,
          status: sql`case when ${model.status} = 'hidden' then ${model.status} else 'ready' end`,
        })
        .where(
          and(
            eq(model.id, file.modelId),
            exists(
              tx
                .select({ one: sql`1` })
                .from(modelFile)
                .where(
                  and(
                    eq(modelFile.modelId, file.modelId),
                    eq(modelFile.kind, "glb"),
                    eq(modelFile.status, "ready"),
                  ),
                ),
            ),
          ),
        )
        .returning({ id: model.id })
    );
  });
  if (published.length === 0) return;
  if (keyStored) await queueKitRebuilds();
  if (!row.thumbnailMediaId) {
    await enqueue(
      "render-thumbnail",
      { modelId: file.modelId },
      { singletonKey: file.modelId },
    );
  }
  await enqueue(
    "embed-model",
    { modelId: file.modelId },
    { singletonKey: file.modelId },
  );
}

/**
 * The jsonb column types its keys as vertexCount and triangleCount, and the
 * plan names them vertices and triangles. The row holds both spellings.
 */
function storedStats(s: Awaited<ReturnType<typeof glbStats>>) {
  const stored: StoredStats = {
    vertexCount: s.vertices,
    triangleCount: s.triangles,
    materials: s.materials,
    textures: s.textures,
    boundingBox: { min: [0, 0, 0], max: [s.bbox.x, s.bbox.y, s.bbox.z] },
    fileSize: s.sizeBytes,
  };
  return { ...stored, ...s };
}

async function validateMedia(
  deps: Deps,
  payload: ModelPayload,
  attempt?: Attempt,
): Promise<void> {
  const { db, storage } = deps;
  const [media] = await db
    .select()
    .from(modelMedia)
    .where(
      and(
        eq(modelMedia.id, payload.uploadId),
        eq(modelMedia.modelId, payload.modelId),
      ),
    );
  if (media?.status !== "pending") return;
  if (!media.storageKey.startsWith("staging/")) return;
  const stagingKey = media.storageKey;
  const guard = and(
    eq(modelMedia.id, media.id),
    eq(modelMedia.status, "pending"),
    eq(modelMedia.storageKey, stagingKey),
  );

  try {
    const buf = await loadStaged(storage, stagingKey, "image", media.sizeBytes);
    const image = await reencodeImage(buf);
    const destination = `media/${media.modelId}/${media.id}.webp`;
    await storage.put(destination, image.webp, "image/webp");
    const [done] = await db
      .update(modelMedia)
      .set({
        storageKey: destination,
        width: image.width,
        height: image.height,
        sizeBytes: image.webp.length,
        status: "ready",
      })
      .where(guard)
      .returning({ id: modelMedia.id });
    if (done) {
      await removeQuietly(storage, stagingKey);
      // A browser-captured thumbnail becomes the model thumbnail when it has none.
      if (media.role === "thumbnail") {
        await db
          .update(model)
          .set({ thumbnailMediaId: media.id })
          .where(
            and(eq(model.id, media.modelId), isNull(model.thumbnailMediaId)),
          );
      }
    }
  } catch (error) {
    rethrowUnlessLast(error, attempt);
    if (!(error instanceof Rejection))
      logger.error({ err: errorSummary(error) }, "validate-upload failed");
    await db.update(modelMedia).set({ status: "rejected" }).where(guard);
    await removeQuietly(storage, stagingKey);
  }
}

/**
 * Removes an object that one attempt wrote, unless a row still references it.
 * A lost reply of the promotion UPDATE leaves a ready row on this key. A failed
 * read skips the delete, because a leaked object is better than a lost one.
 */
async function removeOwnObject(
  db: Db,
  storage: Storage,
  uploadId: string,
  key: string,
): Promise<void> {
  try {
    const [row] = await db
      .select({ key: requestMedia.storageKey })
      .from(requestMedia)
      .where(eq(requestMedia.id, uploadId));
    if (row?.key === key) return;
  } catch (error) {
    logger.warn(
      { key, err: errorSummary(error) },
      "Could not check the row, so the object stays",
    );
    return;
  }
  await removeQuietly(storage, key);
}

/** Checks a request reference image with the same image rules as model media. */
async function validateRequestMedia(
  deps: Deps,
  payload: RequestPayload,
  attempt?: Attempt,
): Promise<void> {
  const { db, storage } = deps;
  // The claim time of the row is a lease. Cleanup releases a claim older than
  // 24 hours. The job expiry is far below that, so a running attempt that
  // renews the lease here always holds a recent one. No row means the claim
  // was released or the row expired, so the job is already handled.
  const [media] = await db
    .update(requestMedia)
    .set({ completedAt: new Date() })
    .where(
      and(
        eq(requestMedia.id, payload.uploadId),
        eq(requestMedia.requestId, payload.requestId),
        eq(requestMedia.status, "pending"),
        isNotNull(requestMedia.completedAt),
      ),
    )
    .returning();
  if (!media) return;
  if (!media.storageKey.startsWith("staging/")) return;
  const stagingKey = media.storageKey;
  const guard = and(
    eq(requestMedia.id, media.id),
    eq(requestMedia.status, "pending"),
    eq(requestMedia.storageKey, stagingKey),
  );

  let destination: string | null = null;
  try {
    const buf = await loadStaged(storage, stagingKey, "image", media.sizeBytes);
    const image = await reencodeImage(buf);
    // Each attempt has its own key, so a losing attempt never removes the object of the winner.
    destination = `request-media/${media.requestId}/${media.id}-${randomUUID()}.webp`;
    await storage.put(destination, image.webp, "image/webp");
    const [done] = await db
      .update(requestMedia)
      .set({
        storageKey: destination,
        width: image.width,
        height: image.height,
        sizeBytes: image.webp.length,
        status: "ready",
      })
      .where(guard)
      .returning({ id: requestMedia.id });
    // No row back means expiry or another attempt took the row. Remove only the object of this attempt.
    if (done) await removeQuietly(storage, stagingKey);
    else await removeOwnObject(db, storage, media.id, destination);
  } catch (error) {
    rethrowUnlessLast(error, attempt);
    if (!(error instanceof Rejection))
      logger.error({ err: errorSummary(error) }, "validate-upload failed");
    await db.update(requestMedia).set({ status: "rejected" }).where(guard);
    await removeQuietly(storage, stagingKey);
    if (destination) {
      await removeOwnObject(db, storage, media.id, destination);
    }
  }
}
