import { eq } from "drizzle-orm";
import { headers as nextHeaders } from "next/headers";
import { getDb } from "@/server/db/client";
import { user } from "@/server/db/schema";
import { permissionFromStatements } from "@/server/services/api-keys";
import { AppError } from "@/server/services/errors";
import type { Actor, Channel, Permission } from "@/server/services/types";
import { getAuth } from "./auth";

function bearerToken(headers: Headers): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(headers.get("authorization") ?? "");
  return match ? match[1] : null;
}

async function loadUser(userId: string) {
  const [row] = await getDb().select().from(user).where(eq(user.id, userId));
  if (!row) return null;
  // A ban with a past expiry no longer applies.
  const banActive =
    row.banned && (!row.banExpires || row.banExpires.getTime() > Date.now());
  return banActive ? null : row;
}

/** Keys are read only from `Authorization: Bearer`. A bad Bearer key never falls back to a session. */
export async function actorFromHeaders(
  headers: Headers,
  channel: Channel,
  opts: { allowSession: boolean },
): Promise<Actor | null> {
  const token = bearerToken(headers);
  if (token) {
    const result = await getAuth().api.verifyApiKey({ body: { key: token } });
    if (!result.valid || !result.key) return null;
    const permission = permissionFromStatements(result.key.permissions);
    const owner = await loadUser(result.key.referenceId);
    if (!permission || !owner) return null;
    return {
      userId: owner.id,
      role: owner.role === "admin" ? "admin" : "user",
      apiKeyId: result.key.id,
      permission,
      channel,
    };
  }
  if (!opts.allowSession) return null;
  const session = await getAuth().api.getSession({ headers });
  if (!session) return null;
  const owner = await loadUser(session.user.id);
  if (!owner) return null;
  return {
    userId: owner.id,
    role: owner.role === "admin" ? "admin" : "user",
    apiKeyId: null,
    permission: "read+write",
    channel,
  };
}

export function requireActor(actor: Actor | null, need: Permission): Actor {
  if (!actor) throw new AppError("unauthorized", "Authentication required.");
  if (need === "read+write" && actor.permission !== "read+write") {
    throw new AppError("forbidden", "This key is read-only.");
  }
  return actor;
}

/** For server components and server actions. Uses only the session cookie, never a Bearer key. */
export async function getWebActor(): Promise<Actor | null> {
  const headers = new Headers(await nextHeaders());
  headers.delete("authorization");
  return actorFromHeaders(headers, "web", { allowSession: true });
}
