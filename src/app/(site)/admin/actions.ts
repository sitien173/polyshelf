"use server";

import { z } from "zod";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { errorSummary, logger } from "@/server/observability/logger";
import { enqueue } from "@/server/queue/boss";
import { mergeCategories } from "@/server/services/categories";
import { AppError, type AppErrorCode } from "@/server/services/errors";
import { setModelHidden } from "@/server/services/models";
import { resolveReport } from "@/server/services/reports";
import { retryFailedJob } from "@/server/services/system-status";
import type { Actor } from "@/server/services/types";
import { setUserRole } from "@/server/services/users";

export type ActionResult<T> =
  { ok: true; data: T } | { ok: false; code: AppErrorCode; message: string };

async function run(
  work: (actor: Actor) => Promise<void>,
): Promise<ActionResult<null>> {
  try {
    const actor = await getWebActor();
    if (!actor) throw new AppError("unauthorized", "Sign in to continue.");
    await work(actor);
    return { ok: true, data: null };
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

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new AppError("invalid_input", "Check the fields.");
  return result.data;
}

export async function resolveReportAction(
  reportId: unknown,
  action: unknown,
): Promise<ActionResult<null>> {
  return run((actor) =>
    resolveReport(
      getDb(),
      actor,
      parse(z.string().min(1), reportId),
      parse(z.enum(["hide", "delete", "dismiss"]), action),
    ),
  );
}

export async function setModelHiddenAction(
  slug: unknown,
  hidden: unknown,
): Promise<ActionResult<null>> {
  return run((actor) =>
    setModelHidden(
      getDb(),
      actor,
      parse(z.string().trim().min(1), slug),
      parse(z.boolean(), hidden),
      { enqueue },
    ),
  );
}

export async function setUserRoleAction(
  userId: unknown,
  role: unknown,
): Promise<ActionResult<null>> {
  return run((actor) =>
    setUserRole(
      getDb(),
      actor,
      parse(z.string().min(1), userId),
      parse(z.enum(["user", "admin"]), role),
    ),
  );
}

export async function mergeCategoriesAction(
  fromId: unknown,
  intoId: unknown,
): Promise<ActionResult<null>> {
  return run((actor) =>
    mergeCategories(
      getDb(),
      actor,
      parse(z.string().min(1), fromId),
      parse(z.string().min(1), intoId),
    ),
  );
}

export async function retryFailedJobAction(
  queue: unknown,
  jobId: unknown,
): Promise<ActionResult<null>> {
  return run((actor) =>
    retryFailedJob(
      getDb(),
      actor,
      parse(z.string().min(1), queue),
      parse(z.string().min(1), jobId),
    ),
  );
}
