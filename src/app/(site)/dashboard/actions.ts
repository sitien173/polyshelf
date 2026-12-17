"use server";

import { z } from "zod";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { errorSummary, logger } from "@/server/observability/logger";
import { enqueue } from "@/server/queue/boss";
import { createApiKey, revokeApiKey } from "@/server/services/api-keys";
import { AppError, type AppErrorCode } from "@/server/services/errors";
import { deleteModel } from "@/server/services/models";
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

const keyInput = z.object({
  name: z.string(),
  permission: z.enum(["read", "read+write"]),
  expiresInDays: z.number().nullable(),
});

/** The response holds the full key. It is the only time the key leaves the server. */
export async function createApiKeyAction(
  input: unknown,
): Promise<ActionResult<{ key: string }>> {
  return run(async (actor) => {
    const parsed = keyInput.safeParse(input);
    if (!parsed.success) {
      throw new AppError("invalid_input", "Check the key settings.");
    }
    const { key } = await createApiKey(actor, parsed.data);
    return { key };
  });
}

export async function revokeApiKeyAction(
  id: string,
): Promise<ActionResult<null>> {
  return run(async (actor) => {
    await revokeApiKey(actor, id);
    return null;
  });
}

export async function deleteModelAction(
  id: string,
): Promise<ActionResult<null>> {
  return run(async (actor) => {
    await deleteModel(getDb(), actor, id, { enqueue });
    return null;
  });
}
