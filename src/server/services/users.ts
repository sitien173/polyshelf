import { and, desc, eq, type SQL, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { user } from "../db/schema";
import { audit } from "./audit";
import { AppError } from "./errors";
import { assertCanWrite } from "./models";
import type { Actor, Page } from "./types";

export type UserRow = {
  id: string;
  name: string;
  email: string;
  role: "user" | "admin";
  banned: boolean;
  createdAt: Date;
};

const PAGE_SIZE = 24;

function assertAdmin(actor: Actor): void {
  if (actor.role !== "admin") {
    throw new AppError("forbidden", "Only an admin can do this");
  }
}

function decodeCursor(cursor: string): { ts: string; id: string } {
  try {
    const [ts, id] = JSON.parse(Buffer.from(cursor, "base64url").toString());
    if (
      typeof ts === "string" &&
      !Number.isNaN(Date.parse(ts)) &&
      typeof id === "string" &&
      id.length > 0
    ) {
      return { ts, id };
    }
  } catch {
    // Falls through to the error below.
  }
  throw new AppError("invalid_input", "Invalid cursor");
}

export async function listUsers(
  db: Db,
  actor: Actor,
  query: { q?: string; cursor?: string },
): Promise<Page<UserRow>> {
  assertAdmin(actor);
  const conditions: SQL[] = [];
  const q = query.q?.trim();
  if (q) {
    const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    conditions.push(
      sql`(${user.name} ilike ${pattern} or ${user.email} ilike ${pattern})`,
    );
  }
  if (query.cursor) {
    const c = decodeCursor(query.cursor);
    conditions.push(
      sql`(${user.createdAt}, ${user.id}) < (${c.ts}::timestamp, ${c.id})`,
    );
  }
  const cursorTs = sql<string>`to_char(${user.createdAt}, 'YYYY-MM-DD"T"HH24:MI:SS.US')`;
  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      banned: user.banned,
      createdAt: user.createdAt,
      cursorTs,
    })
    .from(user)
    .where(and(...conditions))
    .orderBy(desc(user.createdAt), desc(user.id))
    .limit(PAGE_SIZE + 1);
  const page = rows.slice(0, PAGE_SIZE);
  const last = page[page.length - 1];
  return {
    items: page.map(({ cursorTs: _ts, role, banned, ...r }) => ({
      ...r,
      role: role === "admin" ? "admin" : "user",
      banned: banned === true,
    })),
    nextCursor:
      rows.length > PAGE_SIZE && last
        ? Buffer.from(JSON.stringify([last.cursorTs, last.id])).toString(
            "base64url",
          )
        : null,
  };
}

export async function setUserRole(
  db: Db,
  actor: Actor,
  userId: string,
  role: "user" | "admin",
): Promise<void> {
  assertAdmin(actor);
  assertCanWrite(actor);
  if (role !== "user" && role !== "admin") {
    throw new AppError("invalid_input", "Role must be user or admin");
  }
  if (userId === actor.userId && role !== "admin") {
    throw new AppError("forbidden", "An admin cannot demote themselves");
  }
  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(user)
      .set({ role })
      .where(eq(user.id, userId))
      .returning({ id: user.id });
    if (!updated) throw new AppError("not_found", "User not found");
    await audit(tx, actor, "user.set_role", "user", userId);
  });
}
