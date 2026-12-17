"use server";

import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { fileKind } from "@/server/db/schema";
import { errorSummary, logger } from "@/server/observability/logger";
import { createDownload } from "@/server/services/downloads";
import { AppError, type AppErrorCode } from "@/server/services/errors";
import { createReport } from "@/server/services/reports";
import { getStorage } from "@/server/storage/s3";

type FileKind = (typeof fileKind.enumValues)[number];
type ReportReason = Parameters<typeof createReport>[3]["reason"];

const MAX_DETAILS = 2000;

function errorCode(error: unknown): AppErrorCode {
  if (error instanceof AppError) return error.code;
  logger.error({ err: errorSummary(error) }, "server action failed");
  return "internal";
}

export async function downloadAction(
  modelId: string,
  format: FileKind,
): Promise<{ url: string } | { error: AppErrorCode }> {
  try {
    if (!fileKind.enumValues.includes(format)) {
      throw new AppError("invalid_input", "Unknown file format");
    }
    const { url } = await createDownload(
      getDb(),
      getStorage(),
      await getWebActor(),
      modelId,
      format,
    );
    return { url };
  } catch (error) {
    return { error: errorCode(error) };
  }
}

export async function reportAction(
  modelId: string,
  input: { reason: ReportReason; details?: string },
): Promise<{ ok: true } | { error: AppErrorCode }> {
  try {
    const actor = await getWebActor();
    if (!actor) throw new AppError("unauthorized", "Authentication required.");
    if ((input.details?.length ?? 0) > MAX_DETAILS) {
      throw new AppError("invalid_input", "Details are too long");
    }
    await createReport(getDb(), actor, modelId, input);
    return { ok: true };
  } catch (error) {
    return { error: errorCode(error) };
  }
}
