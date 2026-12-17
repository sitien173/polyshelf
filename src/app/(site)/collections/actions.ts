"use server";

import type { ZodType } from "zod";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { errorSummary, logger } from "@/server/observability/logger";
import {
  addCollectionModels,
  createCollection,
  deleteCollection,
  removeCollectionModels,
  updateCollection,
} from "@/server/services/collections";
import { AppError, type AppErrorCode } from "@/server/services/errors";
import {
  collectionModelsInput,
  createCollectionInput,
  updateCollectionInput,
} from "@/server/services/schemas";
import type { Actor } from "@/server/services/types";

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

export async function createCollectionAction(
  input: unknown,
): Promise<ActionResult<{ id: string; name: string }>> {
  return run(async (actor) => {
    const created = await createCollection(
      getDb(),
      actor,
      parse(createCollectionInput, input),
    );
    return { id: created.id, name: created.name };
  });
}

export async function updateCollectionAction(
  id: string,
  input: unknown,
): Promise<ActionResult<null>> {
  return run(async (actor) => {
    await updateCollection(
      getDb(),
      actor,
      id,
      parse(updateCollectionInput, input),
    );
    return null;
  });
}

export async function deleteCollectionAction(
  id: string,
): Promise<ActionResult<null>> {
  return run(async (actor) => {
    await deleteCollection(getDb(), actor, id);
    return null;
  });
}

export async function addCollectionModelsAction(
  id: string,
  models: unknown,
): Promise<ActionResult<null>> {
  return run(async (actor) => {
    await addCollectionModels(
      getDb(),
      actor,
      id,
      parse(collectionModelsInput, { models }).models,
    );
    return null;
  });
}

export async function removeCollectionModelsAction(
  id: string,
  models: unknown,
): Promise<ActionResult<null>> {
  return run(async (actor) => {
    await removeCollectionModels(
      getDb(),
      actor,
      id,
      parse(collectionModelsInput, { models }).models,
    );
    return null;
  });
}
