import { and, desc, eq } from "drizzle-orm";
import { getAuth } from "@/server/auth/auth";
import { getDb } from "@/server/db/client";
import { apikey } from "@/server/db/schema";
import { AppError } from "./errors";
import type { Actor, Permission } from "./types";

export type ApiKeySummary = {
  id: string;
  name: string | null;
  start: string | null;
  permission: Permission;
  createdAt: Date;
  expiresAt: Date | null;
};

export function permissionStatements(
  permission: Permission,
): Record<string, string[]> {
  return { models: permission === "read" ? ["read"] : ["read", "write"] };
}

export function permissionFromStatements(
  permissions: unknown,
): Permission | null {
  const parsed =
    typeof permissions === "string" ? safeParse(permissions) : permissions;
  const models = (parsed as { models?: unknown } | null)?.models;
  if (!Array.isArray(models) || !models.includes("read")) return null;
  return models.includes("write") ? "read+write" : "read";
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function requireWebActor(actor: Actor): void {
  if (actor.channel !== "web" || actor.apiKeyId !== null) {
    throw new AppError("forbidden", "Only web sessions can manage API keys.");
  }
}

export async function createApiKey(
  actor: Actor,
  input: { name: string; permission: Permission; expiresInDays: number | null },
): Promise<{ id: string; key: string; start: string }> {
  requireWebActor(actor);
  const name = input.name.trim();
  if (name.length < 1 || name.length > 32) {
    throw new AppError("invalid_input", "Key name must be 1 to 32 characters.");
  }
  if (
    input.expiresInDays !== null &&
    (!Number.isInteger(input.expiresInDays) ||
      input.expiresInDays < 1 ||
      input.expiresInDays > 365)
  ) {
    throw new AppError("invalid_input", "Expiry must be 1 to 365 days.");
  }
  const created = await getAuth().api.createApiKey({
    body: {
      userId: actor.userId,
      name,
      expiresIn:
        input.expiresInDays === null ? null : input.expiresInDays * 86_400,
      permissions: permissionStatements(input.permission),
    },
  });
  return { id: created.id, key: created.key, start: created.start ?? "" };
}

export async function listApiKeys(actor: Actor): Promise<ApiKeySummary[]> {
  requireWebActor(actor);
  const rows = await getDb()
    .select({
      id: apikey.id,
      name: apikey.name,
      start: apikey.start,
      permissions: apikey.permissions,
      createdAt: apikey.createdAt,
      expiresAt: apikey.expiresAt,
    })
    .from(apikey)
    .where(eq(apikey.referenceId, actor.userId))
    .orderBy(desc(apikey.createdAt));
  return rows.map(({ permissions, ...rest }) => ({
    ...rest,
    permission: permissionFromStatements(permissions) ?? "read",
  }));
}

export async function revokeApiKey(actor: Actor, id: string): Promise<void> {
  requireWebActor(actor);
  const deleted = await getDb()
    .delete(apikey)
    .where(and(eq(apikey.id, id), eq(apikey.referenceId, actor.userId)))
    .returning({ id: apikey.id });
  if (deleted.length === 0) throw new AppError("not_found", "Key not found.");
}
