"use server";

import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { errorSummary, logger } from "@/server/observability/logger";
import { enqueue } from "@/server/queue/boss";
import { AppError, type AppErrorCode } from "@/server/services/errors";
import {
  completeRequestUpload,
  createRequestWithImages,
} from "@/server/services/files";
import {
  cancelRequest,
  claimRequest,
  fulfillRequest,
} from "@/server/services/requests";
import { createRequestInput } from "@/server/services/schemas";
import type { Actor } from "@/server/services/types";
import { getStorage } from "@/server/storage/s3";

export type ActionResult<T = void> =
  { ok: true; data: T } | { ok: false; code: AppErrorCode; message: string };

async function run<T = void>(
  work: (actor: Actor) => Promise<T>,
): Promise<ActionResult<T>> {
  try {
    const actor = await getWebActor();
    if (!actor) throw new AppError("unauthorized", "Sign in to continue.");
    return { ok: true, data: await work(actor) };
  } catch (error) {
    if (error instanceof AppError) {
      return { ok: false, code: error.code, message: error.message };
    }
    logger.error({ err: errorSummary(error) }, "server action failed");
    return {
      ok: false,
      code: "internal",
      message: "Something went wrong. Try again.",
    };
  }
}

export type CreatedRequest = {
  id: string;
  uploads: { uploadId: string; url: string }[];
};

/** Returns a presigned URL for each image. The browser sends the files, then completes each upload. */
export async function createRequestAction(
  input: unknown,
): Promise<ActionResult<CreatedRequest>> {
  return run(async (actor) => {
    const parsed = createRequestInput.safeParse(input);
    if (!parsed.success) {
      throw new AppError("invalid_input", "Check the request fields.");
    }
    const { request, uploads } = await createRequestWithImages(
      getDb(),
      getStorage(),
      actor,
      parsed.data,
    );
    return {
      id: request.id,
      uploads: uploads.map((u) => ({ uploadId: u.uploadId, url: u.url })),
    };
  });
}

export async function completeRequestUploadAction(
  id: string,
  uploadId: string,
): Promise<ActionResult> {
  return run(async (actor) => {
    await completeRequestUpload(getDb(), actor, id, uploadId, enqueue);
  });
}

export async function claimRequestAction(id: string): Promise<ActionResult> {
  return run(async (actor) => {
    await claimRequest(getDb(), actor, id);
  });
}

export async function cancelRequestAction(id: string): Promise<ActionResult> {
  return run(async (actor) => {
    await cancelRequest(getDb(), actor, id);
  });
}

export async function fulfillRequestAction(
  id: string,
  modelId: string,
): Promise<ActionResult> {
  return run(async (actor) => {
    await fulfillRequest(getDb(), actor, id, modelId);
  });
}
