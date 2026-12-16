import { randomUUID } from "node:crypto";
import { afterAll, beforeAll } from "vitest";
import { getAuth } from "@/server/auth/auth";
import { type Db, getDb } from "@/server/db/client";
import { user } from "@/server/db/schema";
import { permissionStatements } from "@/server/services/api-keys";
import type { Permission } from "@/server/services/types";
import type { TestDb } from "./db";

/**
 * Points the lazy auth singleton and getDb at the per-file test database.
 * Call once after setupTestDb at the top level of a test file.
 */
export function bindAuthToTestDb(ctx: TestDb): void {
  const previous = process.env.DATABASE_URL;
  beforeAll(() => {
    process.env.DATABASE_URL = ctx.url;
  });
  afterAll(async () => {
    await (
      getDb() as unknown as { $client: { end(): Promise<void> } }
    ).$client.end();
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
  });
}

export async function createTestUser(
  db: Db,
  opts: { email?: string; name?: string; role?: "user" | "admin" } = {},
) {
  const id = randomUUID();
  const [row] = await db
    .insert(user)
    .values({
      id,
      email: opts.email ?? `user-${id}@example.test`,
      name: opts.name ?? "Test User",
      role: opts.role ?? "user",
    })
    .returning();
  return row;
}

/** Creates a hashed key through the plugin. Returns the one-time plain key. */
export async function createTestApiKey(
  userId: string,
  permission: Permission,
): Promise<{ id: string; key: string }> {
  const created = await getAuth().api.createApiKey({
    body: {
      userId,
      name: "test",
      permissions: permissionStatements(permission),
    },
  });
  return { id: created.id, key: created.key };
}
