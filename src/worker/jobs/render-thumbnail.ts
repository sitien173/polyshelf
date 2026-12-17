import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { getEnv } from "@/lib/env";
import type { Db } from "@/server/db/client";
import { model, modelFile, modelMedia } from "@/server/db/schema";
import { errorSummary, logger } from "@/server/observability/logger";
import type { JobPayloads } from "@/server/queue/jobs";
import type { Storage } from "@/server/storage/s3";
import { renderThumbnail } from "../render/thumbnail";

type Deps = {
  db: Db;
  storage: Storage;
  render?: (glb: Buffer) => Promise<Buffer>;
};

const SIZE = 1024;

/**
 * Renders the thumbnail of the model GLB. A failure is logged and leaves the
 * model without a thumbnail, as the plan requires. The model status stays.
 */
export async function renderThumbnailJob(
  { db, storage, render = renderThumbnail }: Deps,
  payload: JobPayloads["render-thumbnail"],
): Promise<void> {
  try {
    const [row] = await db
      .select({ thumbnailMediaId: model.thumbnailMediaId })
      .from(model)
      .where(eq(model.id, payload.modelId));
    if (!row || row.thumbnailMediaId) return;
    const [glb] = await db
      .select({ key: modelFile.storageKey })
      .from(modelFile)
      .where(
        and(
          eq(modelFile.modelId, payload.modelId),
          eq(modelFile.kind, "glb"),
          eq(modelFile.status, "ready"),
        ),
      );
    if (!glb) return;

    const head = await storage.head(glb.key);
    if (!head || head.size > getEnv().MAX_GLB_BYTES) {
      throw new Error("The GLB is missing or above the size limit");
    }
    const webp = await render(
      await storage.getBuffer(glb.key, getEnv().MAX_GLB_BYTES),
    );

    const mediaId = randomUUID();
    const key = `media/${payload.modelId}/${mediaId}.webp`;
    await storage.put(key, webp, "image/webp");
    const stored = await db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(model)
        .set({ thumbnailMediaId: mediaId })
        .where(
          and(eq(model.id, payload.modelId), isNull(model.thumbnailMediaId)),
        )
        .returning({ id: model.id });
      if (!claimed) return false;
      await tx.insert(modelMedia).values({
        id: mediaId,
        modelId: payload.modelId,
        role: "thumbnail",
        storageKey: key,
        width: SIZE,
        height: SIZE,
        sort: 0,
        sizeBytes: webp.length,
        status: "ready",
      });
      return true;
    });
    // A concurrent job set a thumbnail first, so this object has no row.
    if (!stored) await storage.remove(key);
  } catch (error) {
    logger.error(
      { modelId: payload.modelId, err: errorSummary(error) },
      "render-thumbnail failed",
    );
  }
}
