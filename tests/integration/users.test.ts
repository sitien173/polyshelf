import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { auditLog, user } from "@/server/db/schema";
import { AppError } from "@/server/services/errors";
import type { Actor } from "@/server/services/types";
import { listUsers, setUserRole } from "@/server/services/users";
import { createTestUser } from "./helpers/auth";
import { setupTestDb } from "./helpers/db";

const ctx = setupTestDb();

function actorOf(userId: string, role: "user" | "admin" = "user"): Actor {
  return {
    userId,
    role,
    apiKeyId: null,
    permission: "read+write",
    channel: "web",
  };
}

async function newActor(role: "user" | "admin" = "user", name?: string) {
  const u = await createTestUser(ctx.db, { role, name });
  return actorOf(u.id, role);
}

async function code(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
  return null;
}

describe("listUsers", () => {
  it("throws forbidden for a non-admin", async () => {
    const plain = await newActor();
    expect(await code(listUsers(ctx.db, plain, {}))).toBe("forbidden");
  });

  it("finds users by name or email and treats % as a literal", async () => {
    const admin = await newActor("admin");
    const found = await createTestUser(ctx.db, {
      name: "Zebulon Quux",
      email: "zq-unique@example.test",
    });
    await createTestUser(ctx.db, { name: "Other Person" });
    const byName = await listUsers(ctx.db, admin, { q: "zebulon" });
    expect(byName.items.map((u) => u.id)).toEqual([found.id]);
    const byEmail = await listUsers(ctx.db, admin, { q: "ZQ-UNIQUE@" });
    expect(byEmail.items.map((u) => u.id)).toEqual([found.id]);
    expect((await listUsers(ctx.db, admin, { q: "%" })).items).toEqual([]);
  });

  it("pages with a cursor and rejects a bad cursor", async () => {
    const admin = await newActor("admin");
    for (let i = 0; i < 30; i++) {
      await createTestUser(ctx.db, { name: `Pager ${i}` });
    }
    const first = await listUsers(ctx.db, admin, { q: "Pager" });
    expect(first.items).toHaveLength(24);
    expect(first.nextCursor).not.toBeNull();
    const second = await listUsers(ctx.db, admin, {
      q: "Pager",
      cursor: first.nextCursor ?? undefined,
    });
    expect(second.items).toHaveLength(6);
    expect(second.nextCursor).toBeNull();
    const ids = new Set([...first.items, ...second.items].map((u) => u.id));
    expect(ids.size).toBe(30);
    expect(await code(listUsers(ctx.db, admin, { cursor: "nope" }))).toBe(
      "invalid_input",
    );
  });
});

describe("setUserRole", () => {
  it("lets an admin promote and demote another user and writes audit rows", async () => {
    const admin = await newActor("admin");
    const target = await createTestUser(ctx.db);
    await setUserRole(ctx.db, admin, target.id, "admin");
    const [promoted] = await ctx.db
      .select()
      .from(user)
      .where(eq(user.id, target.id));
    expect(promoted.role).toBe("admin");
    await setUserRole(ctx.db, admin, target.id, "user");
    const [demoted] = await ctx.db
      .select()
      .from(user)
      .where(eq(user.id, target.id));
    expect(demoted.role).toBe("user");
    const rows = await ctx.db
      .select()
      .from(auditLog)
      .where(
        and(eq(auditLog.targetType, "user"), eq(auditLog.targetId, target.id)),
      );
    expect(rows.map((r) => r.action)).toEqual([
      "user.set_role",
      "user.set_role",
    ]);
    expect(rows.every((r) => r.actorUserId === admin.userId)).toBe(true);
  });

  it("rejects a non-admin, a self-demotion, a bad role, and an unknown user", async () => {
    const admin = await newActor("admin");
    const plain = await newActor();
    const target = await createTestUser(ctx.db);
    expect(await code(setUserRole(ctx.db, plain, target.id, "admin"))).toBe(
      "forbidden",
    );
    expect(await code(setUserRole(ctx.db, admin, admin.userId, "user"))).toBe(
      "forbidden",
    );
    const [self] = await ctx.db
      .select()
      .from(user)
      .where(eq(user.id, admin.userId));
    expect(self.role).toBe("admin");
    expect(
      await code(setUserRole(ctx.db, admin, target.id, "owner" as "user")),
    ).toBe("invalid_input");
    expect(await code(setUserRole(ctx.db, admin, "missing-id", "admin"))).toBe(
      "not_found",
    );
    expect(
      await code(
        setUserRole(
          ctx.db,
          { ...admin, permission: "read" },
          target.id,
          "admin",
        ),
      ),
    ).toBe("forbidden");
  });
});
