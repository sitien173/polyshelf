import { eq } from "drizzle-orm";
import type { Db } from "@/server/db/client";
import { getDb } from "@/server/db/client";
import { model, modelEmbedding, modelTag, tag } from "@/server/db/schema";
import type { JobPayloads } from "@/server/queue/jobs";
import {
  buildEmbeddingText,
  contentHash,
  EMBED_MODEL,
  embedTexts,
} from "@/server/services/embeddings";

/**
 * Embeds title, description, tags, and prompt. It skips Voyage AI when the
 * stored content hash matches. A Voyage AI failure throws, so pg-boss retries
 * with the backoff that `queueOptions` sets for this queue.
 */
export async function embedModel(
  payload: JobPayloads["embed-model"],
  db: Db = getDb(),
): Promise<void> {
  if (!process.env.VOYAGE_API_KEY) return;
  const [row] = await db
    .select({
      title: model.title,
      description: model.description,
      prompt: model.prompt,
      deletedAt: model.deletedAt,
    })
    .from(model)
    .where(eq(model.id, payload.modelId));
  if (!row || row.deletedAt) return;

  const tags = await db
    .select({ name: tag.name })
    .from(modelTag)
    .innerJoin(tag, eq(tag.id, modelTag.tagId))
    .where(eq(modelTag.modelId, payload.modelId))
    .orderBy(tag.name);
  const text = buildEmbeddingText({ ...row, tags: tags.map((t) => t.name) });
  const hash = contentHash(text);

  const [existing] = await db
    .select({
      contentHash: modelEmbedding.contentHash,
      embedModel: modelEmbedding.embedModel,
    })
    .from(modelEmbedding)
    .where(eq(modelEmbedding.modelId, payload.modelId));
  if (existing?.contentHash === hash && existing.embedModel === EMBED_MODEL) {
    return;
  }

  const [embedding] = await embedTexts([text], "document");
  await db
    .insert(modelEmbedding)
    .values({
      modelId: payload.modelId,
      embedding,
      embedModel: EMBED_MODEL,
      contentHash: hash,
    })
    .onConflictDoUpdate({
      target: modelEmbedding.modelId,
      set: {
        embedding,
        embedModel: EMBED_MODEL,
        contentHash: hash,
        embeddedAt: new Date(),
      },
    });
}
