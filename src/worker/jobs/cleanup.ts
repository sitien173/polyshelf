import { and, eq, isNull, like, lt, or } from "drizzle-orm";
import type { Db } from "@/server/db/client";
import { model, modelFile, modelMedia, requestMedia } from "@/server/db/schema";
import { errorSummary, logger } from "@/server/observability/logger";
import type { Storage } from "@/server/storage/s3";

const HOUR_MS = 60 * 60 * 1000;
const STAGING_MAX_AGE_MS = 24 * HOUR_MS;
const PURGE_AFTER_MS = 30 * 24 * HOUR_MS;

type Deps = { db: Db; storage: Storage };

/** True when a ready row or a pending request image row still points to the key, so the object must stay. */
async function isReferenced(db: Db, key: string): Promise<boolean> {
  const [file] = await db
    .select({ id: modelFile.id })
    .from(modelFile)
    .where(and(eq(modelFile.storageKey, key), eq(modelFile.status, "ready")));
  if (file) return true;
  const [media] = await db
    .select({ id: modelMedia.id })
    .from(modelMedia)
    .where(and(eq(modelMedia.storageKey, key), eq(modelMedia.status, "ready")));
  if (media) return true;
  const [requestImage] = await db
    .select({ id: requestMedia.id })
    .from(requestMedia)
    .where(
      and(eq(requestMedia.storageKey, key), eq(requestMedia.status, "pending")),
    );
  return Boolean(requestImage);
}

/**
 * Deletes pending request image reservations that expired, and removes their
 * staging objects. A row expires when it was never claimed and is older than
 * the cutoff, or when its claim is older than the cutoff. The claim in
 * `completeRequestUpload` and this DELETE lock the same row, so only one wins.
 */
async function releaseExpiredRequestImages(
  { db, storage }: Deps,
  cutoff: Date,
): Promise<void> {
  const released = await db
    .delete(requestMedia)
    .where(
      and(
        eq(requestMedia.status, "pending"),
        like(requestMedia.storageKey, "staging/%"),
        or(
          and(
            isNull(requestMedia.completedAt),
            lt(requestMedia.createdAt, cutoff),
          ),
          lt(requestMedia.completedAt, cutoff),
        ),
      ),
    )
    .returning({ key: requestMedia.storageKey });
  for (const { key } of released) await storage.remove(key);
}

/**
 * Removes staging objects older than 24 hours, unless a ready row uses them.
 * A pending row of a removed object becomes rejected.
 */
export async function cleanupStaging(
  { db, storage }: Deps,
  now = new Date(),
): Promise<void> {
  const cutoff = new Date(now.getTime() - STAGING_MAX_AGE_MS);
  await releaseExpiredRequestImages({ db, storage }, cutoff);
  const keys = await storage.listOlderThan("staging/", cutoff);
  for (const key of keys) {
    if (await isReferenced(db, key)) continue;
    await storage.remove(key);
    // An abandoned upload must not keep counting against the storage cap.
    const pending = (
      column: typeof modelFile.status | typeof modelMedia.status,
    ) => eq(column, "pending");
    await db
      .update(modelFile)
      .set({ status: "rejected" })
      .where(and(eq(modelFile.storageKey, key), pending(modelFile.status)));
    await db
      .update(modelMedia)
      .set({ status: "rejected" })
      .where(and(eq(modelMedia.storageKey, key), pending(modelMedia.status)));
  }
}

/** Removes the objects and rows of models deleted more than 30 days ago. */
export async function purgeDeleted(
  { db, storage }: Deps,
  now = new Date(),
): Promise<void> {
  const old = await db
    .select({ id: model.id })
    .from(model)
    .where(lt(model.deletedAt, new Date(now.getTime() - PURGE_AFTER_MS)));
  const failed: string[] = [];
  for (const { id } of old) {
    try {
      const files = await db
        .select({ key: modelFile.storageKey })
        .from(modelFile)
        .where(eq(modelFile.modelId, id));
      const media = await db
        .select({ key: modelMedia.storageKey })
        .from(modelMedia)
        .where(eq(modelMedia.modelId, id));
      for (const { key } of [...files, ...media]) await storage.remove(key);
      await db.delete(model).where(eq(model.id, id));
    } catch (error) {
      // The row stays, so the next daily run tries again.
      logger.error({ id, err: errorSummary(error) }, "purge-deleted failed");
      failed.push(id);
    }
  }
  if (failed.length > 0) {
    throw new Error(
      `Could not purge ${failed.length} models: ${failed.join(", ")}`,
    );
  }
}
