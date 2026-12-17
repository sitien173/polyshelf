import { and, asc, desc, eq, type SQL, sql } from "drizzle-orm";
import { checkRateLimit } from "../auth/rate-limit";
import type { Db, Tx } from "../db/client";
import type { requestStatus } from "../db/schema";
import { modelRequest, requestMedia } from "../db/schema";
import { audit } from "./audit";
import { ensureCategory } from "./categories";
import { AppError } from "./errors";
import { assertCanWrite, loadManagedModel } from "./models";
import type { CreateRequestInput } from "./schemas";
import type { Actor, Page } from "./types";

export type ModelRequest = typeof modelRequest.$inferSelect;
export type RequestStatus = (typeof requestStatus.enumValues)[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_LIMIT = 24;
const MAX_LIMIT = 60;

export async function createRequest(
  db: Db | Tx,
  actor: Actor,
  input: Omit<CreateRequestInput, "images">,
): Promise<ModelRequest> {
  assertCanWrite(actor);
  checkRateLimit("request", actor.userId);
  if (actor.apiKeyId) checkRateLimit("request", `key:${actor.apiKeyId}`);
  const title = input.title.trim();
  if (!title) throw new AppError("invalid_input", "A title is required");
  const categoryRow = input.category
    ? await ensureCategory(db as Db, actor, input.category)
    : null;
  const [created] = await db
    .insert(modelRequest)
    .values({
      requesterId: actor.userId,
      apiKeyId: actor.apiKeyId,
      title,
      prompt: input.prompt,
      note: input.note ?? "",
      categoryId: categoryRow?.id ?? null,
    })
    .returning();
  return created;
}

function encodeCursor(ts: string, id: string): string {
  return Buffer.from(JSON.stringify([ts, id])).toString("base64url");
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

export async function listRequests(
  db: Db,
  query: {
    status?: RequestStatus;
    mine?: Actor;
    cursor?: string;
    limit?: number;
  },
): Promise<Page<ModelRequest>> {
  const limit = Math.min(Math.max(query.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
  const conditions: SQL[] = [];
  if (query.status) conditions.push(eq(modelRequest.status, query.status));
  if (query.mine) {
    conditions.push(eq(modelRequest.requesterId, query.mine.userId));
  }
  if (query.cursor) {
    const c = decodeCursor(query.cursor);
    conditions.push(
      sql`(${modelRequest.createdAt}, ${modelRequest.id}) < (${c.ts}::timestamptz, ${c.id}::uuid)`,
    );
  }
  const cursorTs = sql<string>`to_char(${modelRequest.createdAt} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
  const rows = await db
    .select({ row: modelRequest, cursorTs })
    .from(modelRequest)
    .where(and(...conditions))
    .orderBy(desc(modelRequest.createdAt), desc(modelRequest.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map((r) => r.row),
    nextCursor:
      rows.length > limit && last
        ? encodeCursor(last.cursorTs, last.row.id)
        : null,
  };
}

export async function getRequest(db: Db, id: string): Promise<ModelRequest> {
  if (!UUID.test(id)) throw new AppError("not_found", "Request not found");
  const [row] = await db
    .select()
    .from(modelRequest)
    .where(eq(modelRequest.id, id));
  if (!row) throw new AppError("not_found", "Request not found");
  return row;
}

export async function claimRequest(
  db: Db,
  actor: Actor,
  id: string,
): Promise<ModelRequest> {
  assertCanWrite(actor);
  const current = await getRequest(db, id);
  // One atomic UPDATE decides the winner of concurrent claims.
  const [claimed] = await db
    .update(modelRequest)
    .set({ status: "claimed", claimedBy: actor.userId, claimedAt: new Date() })
    .where(
      and(eq(modelRequest.id, current.id), eq(modelRequest.status, "open")),
    )
    .returning();
  if (!claimed) throw new AppError("conflict", "Request is not open");
  await audit(db, actor, "request.claim", "request", claimed.id);
  return claimed;
}

export async function fulfillRequest(
  db: Db,
  actor: Actor,
  id: string,
  modelIdOrSlug: string,
): Promise<ModelRequest> {
  assertCanWrite(actor);
  const current = await getRequest(db, id);
  if (current.status !== "claimed") {
    throw new AppError("conflict", "Request is not claimed");
  }
  if (actor.role !== "admin" && current.claimedBy !== actor.userId) {
    throw new AppError("forbidden", "Only the claimer or an admin can do this");
  }
  // Allows the model owner or an admin, and rejects a deleted model.
  const target = await loadManagedModel(db, actor, modelIdOrSlug);
  const [done] = await db
    .update(modelRequest)
    .set({ status: "fulfilled", fulfilledModelId: target.id })
    .where(
      and(eq(modelRequest.id, current.id), eq(modelRequest.status, "claimed")),
    )
    .returning();
  if (!done) throw new AppError("conflict", "Request is not claimed");
  await audit(db, actor, "request.fulfill", "request", done.id);
  return done;
}

export async function cancelRequest(
  db: Db,
  actor: Actor,
  id: string,
): Promise<ModelRequest> {
  assertCanWrite(actor);
  const current = await getRequest(db, id);
  if (actor.role !== "admin" && current.requesterId !== actor.userId) {
    throw new AppError(
      "forbidden",
      "Only the requester or an admin can do this",
    );
  }
  const [cancelled] = await db
    .update(modelRequest)
    .set({ status: "cancelled" })
    .where(
      and(
        eq(modelRequest.id, current.id),
        sql`${modelRequest.status} in ('open', 'claimed')`,
      ),
    )
    .returning();
  if (!cancelled) throw new AppError("conflict", "Request is already closed");
  await audit(db, actor, "request.cancel", "request", cancelled.id);
  return cancelled;
}

/** Only the requester, the claimer, and admins see the note of a request. */
export function canSeeRequestNote(
  row: ModelRequest,
  viewer: Actor | null,
): boolean {
  if (!viewer) return false;
  return (
    viewer.role === "admin" ||
    viewer.userId === row.requesterId ||
    (row.claimedBy !== null && viewer.userId === row.claimedBy)
  );
}

/** Lists the ready images of a request in display order. */
export async function listReadyRequestImages(db: Db, requestId: string) {
  return db
    .select()
    .from(requestMedia)
    .where(
      and(
        eq(requestMedia.requestId, requestId),
        eq(requestMedia.status, "ready"),
      ),
    )
    .orderBy(asc(requestMedia.sort), asc(requestMedia.id));
}
