"use server";

import type { ZodType } from "zod";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { errorSummary, logger } from "@/server/observability/logger";
import { enqueue } from "@/server/queue/boss";
import { AppError, type AppErrorCode } from "@/server/services/errors";
import {
  addKitModels,
  createKit,
  deleteKit,
  getKitDownload,
  type KitDownload,
  removeKitModels,
  reorderKitModels,
  updateKit,
} from "@/server/services/kits";
import {
  createKitInput,
  kitModelsInput,
  reorderKitModelsInput,
  updateKitInput,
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

export async function createKitAction(
  input: unknown,
): Promise<ActionResult<{ slug: string }>> {
  return run(async (actor) => {
    const kit = await createKit(getDb(), actor, parse(createKitInput, input), {
      enqueue,
    });
    return { slug: kit.slug };
  });
}

export async function updateKitAction(
  slug: string,
  input: unknown,
): Promise<ActionResult<{ slug: string }>> {
  return run(async (actor) => {
    const kit = await updateKit(
      getDb(),
      actor,
      slug,
      parse(updateKitInput, input),
      { enqueue },
    );
    return { slug: kit.slug };
  });
}

export async function deleteKitAction(
  slug: string,
): Promise<ActionResult<null>> {
  return run(async (actor) => {
    await deleteKit(getDb(), actor, slug);
    return null;
  });
}

export async function addKitModelsAction(
  slug: string,
  models: unknown,
): Promise<ActionResult<null>> {
  return run(async (actor) => {
    await addKitModels(
      getDb(),
      actor,
      slug,
      parse(kitModelsInput, { models }).models,
      { enqueue },
    );
    return null;
  });
}

export async function removeKitModelsAction(
  slug: string,
  models: unknown,
): Promise<ActionResult<null>> {
  return run(async (actor) => {
    await removeKitModels(
      getDb(),
      actor,
      slug,
      parse(kitModelsInput, { models }).models,
      { enqueue },
    );
    return null;
  });
}

export async function reorderKitModelsAction(
  slug: string,
  models: unknown,
): Promise<ActionResult<null>> {
  return run(async (actor) => {
    await reorderKitModels(
      getDb(),
      actor,
      slug,
      parse(reorderKitModelsInput, { models }).models,
      { enqueue },
    );
    return null;
  });
}

/** Returns the service result, so the client can poll while the ZIP builds. */
export async function getKitDownloadAction(
  slug: string,
): Promise<ActionResult<KitDownload>> {
  return run((actor) =>
    getKitDownload(getDb(), getStorage(), actor, slug, "web", { enqueue }),
  );
}
