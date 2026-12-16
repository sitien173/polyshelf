import { and, desc, eq, type SQL, sql } from "drizzle-orm";
import { checkRateLimit } from "../auth/rate-limit";
import type { Db } from "../db/client";
import type { reportStatus } from "../db/schema";
import { model, modelReport } from "../db/schema";
import { audit } from "./audit";
import { AppError } from "./errors";
import {
  assertCanWrite,
  deleteModel,
  loadVisibleModel,
  setModelHidden,
} from "./models";
import type { Actor, Page } from "./types";

export type ReportStatus = (typeof reportStatus.enumValues)[number];
export type ReportRow = typeof modelReport.$inferSelect & {
  modelSlug: string;
  modelTitle: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE_SIZE = 24;
const REASONS = ["copyright", "illegal", "offensive", "spam", "other"] as const;

function assertAdmin(actor: Actor): void {
  if (actor.role !== "admin") {
    throw new AppError("forbidden", "Only an admin can do this");
  }
}

export async function createReport(
  db: Db,
  actor: Actor,
  modelIdOrSlug: string,
  input: {
    reason: (typeof REASONS)[number];
    details?: string;
  },
): Promise<void> {
  assertCanWrite(actor);
  if (!REASONS.includes(input.reason)) {
    throw new AppError(
      "invalid_input",
      `Reason must be one of: ${REASONS.join(", ")}`,
    );
  }
  checkRateLimit("report", actor.userId);
  if (actor.apiKeyId) checkRateLimit("report", `key:${actor.apiKeyId}`);
  const target = await loadVisibleModel(db, actor, modelIdOrSlug);
  await db.insert(modelReport).values({
    modelId: target.id,
    reporterId: actor.userId,
    reason: input.reason,
    details: input.details ?? "",
  });
}

function decodeCursor(cursor: string): { ts: string; id: string } {
  try {
    const [ts, id] = JSON.parse(Buffer.from(cursor, "base64url").toString());
    if (
      typeof ts === "string" &&
      !Number.isNaN(Date.parse(ts)) &&
      typeof id === "string" &&
      UUID.test(id)
    ) {
      return { ts, id };
    }
  } catch {
    // Falls through to the error below.
  }
  throw new AppError("invalid_input", "Invalid cursor");
}

export async function listReports(
  db: Db,
  actor: Actor,
  query: { status?: ReportStatus; cursor?: string },
): Promise<Page<ReportRow>> {
  assertAdmin(actor);
  const conditions: SQL[] = [];
  if (query.status) conditions.push(eq(modelReport.status, query.status));
  if (query.cursor) {
    const c = decodeCursor(query.cursor);
    conditions.push(
      sql`(${modelReport.createdAt}, ${modelReport.id}) < (${c.ts}::timestamptz, ${c.id}::uuid)`,
    );
  }
  const cursorTs = sql<string>`to_char(${modelReport.createdAt} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
  const rows = await db
    .select({
      report: modelReport,
      modelSlug: model.slug,
      modelTitle: model.title,
      cursorTs,
    })
    .from(modelReport)
    .innerJoin(model, eq(model.id, modelReport.modelId))
    .where(and(...conditions))
    .orderBy(desc(modelReport.createdAt), desc(modelReport.id))
    .limit(PAGE_SIZE + 1);
  const page = rows.slice(0, PAGE_SIZE);
  const last = page[page.length - 1];
  return {
    items: page.map((r) => ({
      ...r.report,
      modelSlug: r.modelSlug,
      modelTitle: r.modelTitle,
    })),
    nextCursor:
      rows.length > PAGE_SIZE && last
        ? Buffer.from(JSON.stringify([last.cursorTs, last.report.id])).toString(
            "base64url",
          )
        : null,
  };
}

export async function resolveReport(
  db: Db,
  actor: Actor,
  reportId: string,
  action: "hide" | "delete" | "dismiss",
): Promise<void> {
  assertAdmin(actor);
  assertCanWrite(actor);
  if (!UUID.test(reportId)) throw new AppError("not_found", "Report not found");
  await db.transaction(async (tx) => {
    const [report] = await tx
      .select()
      .from(modelReport)
      .where(eq(modelReport.id, reportId))
      .for("update");
    if (!report) throw new AppError("not_found", "Report not found");
    if (report.status !== "open") {
      throw new AppError("conflict", "Report is already closed");
    }

    if (action !== "dismiss") {
      const [target] = await tx
        .select({ deletedAt: model.deletedAt })
        .from(model)
        .where(eq(model.id, report.modelId));
      // A model that is already deleted needs no further change.
      if (!target?.deletedAt) {
        if (action === "hide")
          await setModelHidden(tx, actor, report.modelId, true);
        else await deleteModel(tx, actor, report.modelId);
      }
    }

    await tx
      .update(modelReport)
      .set({ status: action === "dismiss" ? "dismissed" : "resolved" })
      .where(eq(modelReport.id, report.id));
    await audit(tx, actor, `report.${action}`, "report", report.id);
  });
}
