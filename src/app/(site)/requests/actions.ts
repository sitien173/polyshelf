"use server";

import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { AppError, type AppErrorCode } from "@/server/services/errors";
import {
  cancelRequest,
  claimRequest,
  createRequest,
  fulfillRequest,
} from "@/server/services/requests";
import { createRequestInput } from "@/server/services/schemas";
import type { Actor } from "@/server/services/types";

export type ActionResult =
  { ok: true } | { ok: false; code: AppErrorCode; message: string };

async function run(
  work: (actor: Actor) => Promise<unknown>,
): Promise<ActionResult> {
  try {
    const actor = await getWebActor();
    if (!actor) throw new AppError("unauthorized", "Sign in to continue.");
    await work(actor);
    return { ok: true };
  } catch (error) {
    if (error instanceof AppError) {
      return { ok: false, code: error.code, message: error.message };
    }
    console.error(error);
    return {
      ok: false,
      code: "internal",
      message: "Something went wrong. Try again.",
    };
  }
}

export async function createRequestAction(
  input: unknown,
): Promise<ActionResult> {
  return run((actor) => {
    const parsed = createRequestInput.safeParse(input);
    if (!parsed.success) {
      throw new AppError("invalid_input", "Check the request fields.");
    }
    return createRequest(getDb(), actor, parsed.data);
  });
}

export async function claimRequestAction(id: string): Promise<ActionResult> {
  return run((actor) => claimRequest(getDb(), actor, id));
}

export async function cancelRequestAction(id: string): Promise<ActionResult> {
  return run((actor) => cancelRequest(getDb(), actor, id));
}

export async function fulfillRequestAction(
  id: string,
  modelId: string,
): Promise<ActionResult> {
  return run((actor) => fulfillRequest(getDb(), actor, id, modelId));
}
