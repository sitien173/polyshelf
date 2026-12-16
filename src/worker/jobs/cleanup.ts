import { and, eq, lt } from "drizzle-orm";
import type { Db } from "@/server/db/client";
import { model, modelFile, modelMedia } from "@/server/db/schema";
import type { Storage } from "@/server/storage/s3";

const HOUR_MS = 60 * 60 * 1000;
const STAGING_MAX_AGE_MS = 24 * HOUR_MS;
const PURGE_AFTER_MS = 30 * 24 * HOUR_MS;

type Deps = { db: Db; storage: Storage };

/** True when a ready row still points to the key, so the object must stay. */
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
  return Boolean(media);
}

/**
 * Removes staging objects older than 24 hours, unless a ready row uses them.
 * A pending row of a removed object becomes rejected.
 */
export async function cleanupStaging(
  { db, storage }: Deps,
  now = new Date(),
): Promise<void> {
  const keys = await storage.listOlderThan(
    "staging/",
    new Date(now.getTime() - STAGING_MAX_AGE_MS),
  );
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
      console.error("purge-deleted", id, String(error));
      failed.push(id);
    }
  }
  if (failed.length > 0) {
    throw new Error(
      `Could not purge ${failed.length} models: ${failed.join(", ")}`,
    );
  }
}
