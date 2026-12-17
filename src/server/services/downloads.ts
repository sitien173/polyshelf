import { and, eq, sql } from "drizzle-orm";
import { checkRateLimit } from "../auth/rate-limit";
import type { Db } from "../db/client";
import {
  downloadEvent,
  kitDownloadEvent,
  model,
  modelFile,
} from "../db/schema";
import type { Storage } from "../storage/s3";
import { AppError } from "./errors";
import { loadVisibleModel } from "./models";
import type { Actor, Channel } from "./types";

type FileKind = (typeof modelFile.$inferSelect)["kind"];

const GET_SECONDS = 300;

export async function createDownload(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  modelIdOrSlug: string,
  format: FileKind,
): Promise<{
  url: string;
  expiresAt: string;
  sizeBytes: number;
  sha256: string | null;
  filename: string;
}> {
  if (!actor) throw new AppError("unauthorized", "Authentication required.");
  checkRateLimit("download", actor.userId);
  if (actor.apiKeyId) checkRateLimit("download", `key:${actor.apiKeyId}`);

  const current = await loadVisibleModel(db, actor, modelIdOrSlug);
  const [file] = await db
    .select()
    .from(modelFile)
    .where(
      and(
        eq(modelFile.modelId, current.id),
        eq(modelFile.kind, format),
        eq(modelFile.status, "ready"),
      ),
    );
  if (!file) throw new AppError("not_found", `No ${format} file is available`);

  const filename = `${current.slug}.${format}`;
  const url = await storage.presignGet(file.storageKey, filename, GET_SECONDS);

  await db.transaction(async (tx) => {
    await tx.insert(downloadEvent).values({
      modelId: current.id,
      fileId: file.id,
      userId: actor.userId,
      apiKeyId: actor.apiKeyId,
      channel: actor.channel,
    });
    await tx
      .update(model)
      .set({ downloadCount: sql`${model.downloadCount} + 1` })
      .where(eq(model.id, current.id));
  });

  return {
    url,
    expiresAt: new Date(Date.now() + GET_SECONDS * 1000).toISOString(),
    sizeBytes: file.sizeBytes ?? 0,
    sha256: file.sha256,
    filename,
  };
}

export async function recordKitDownload(
  db: Db,
  actor: Actor,
  kitId: string,
  channel: Channel,
): Promise<void> {
  await db.insert(kitDownloadEvent).values({
    kitId,
    userId: actor.userId,
    apiKeyId: actor.apiKeyId,
    channel,
  });
}
