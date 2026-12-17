"use server";

import type { ZodType } from "zod";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { errorSummary, logger } from "@/server/observability/logger";
import { enqueue } from "@/server/queue/boss";
import { AppError, type AppErrorCode } from "@/server/services/errors";
import {
  completeUpload,
  createUpload,
  getUploadStatus,
  type UploadStatus,
} from "@/server/services/files";
import { createModel, getModel, updateModel } from "@/server/services/models";
import {
  createModelInput,
  createUploadInput,
  updateModelInput,
} from "@/server/services/schemas";
import type { Actor } from "@/server/services/types";
import { getStorage } from "@/server/storage/s3";

export type ActionResult<T> =
  { ok: true; data: T } | { ok: false; code: AppErrorCode; message: string };

async function run<T>(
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

function parse<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new AppError("invalid_input", "Check the fields.");
  return result.data;
}

export async function createModelAction(
  input: unknown,
): Promise<ActionResult<{ id: string; slug: string }>> {
  return run(async (actor) => {
    const created = await createModel(
      getDb(),
      actor,
      parse(createModelInput, input),
    );
    return { id: created.id, slug: created.slug };
  });
}

export async function updateModelAction(
  idOrSlug: string,
  input: unknown,
): Promise<ActionResult<{ id: string; slug: string }>> {
  return run(async (actor) => {
    const updated = await updateModel(
      getDb(),
      actor,
      idOrSlug,
      parse(updateModelInput, input),
      { enqueue },
    );
    return { id: updated.id, slug: updated.slug };
  });
}

/** Returns a presigned PUT URL. The browser sends the file to storage, never to this server. */
export async function createUploadAction(
  modelId: string,
  input: unknown,
): Promise<
  ActionResult<{
    uploadId: string;
    uploadUrl: string;
    headers: Record<string, string>;
  }>
> {
  return run(async (actor) => {
    const { uploadId, uploadUrl, headers } = await createUpload(
      getDb(),
      getStorage(),
      actor,
      modelId,
      parse(createUploadInput, input),
    );
    return { uploadId, uploadUrl, headers };
  });
}

export async function completeUploadAction(
  modelId: string,
  uploadId: string,
): Promise<ActionResult<{ status: "processing" }>> {
  return run((actor) =>
    completeUpload(getDb(), getStorage(), actor, modelId, uploadId, {
      enqueue,
    }),
  );
}

export async function getUploadStatusAction(
  modelId: string,
  uploadId: string,
): Promise<ActionResult<UploadStatus>> {
  return run((actor) => getUploadStatus(getDb(), actor, modelId, uploadId));
}

export async function getModelProgressAction(
  modelId: string,
): Promise<ActionResult<{ status: string; slug: string }>> {
  return run(async (actor) => {
    const found = await getModel(getDb(), actor, modelId);
    return { status: found.status, slug: found.slug };
  });
}
