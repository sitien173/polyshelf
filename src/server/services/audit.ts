import type { Db, Tx } from "../db/client";
import { auditLog } from "../db/schema";
import type { Actor } from "./types";

export async function audit(
  db: Db | Tx,
  actor: Actor,
  action: string,
  targetType: string,
  targetId: string,
): Promise<void> {
  await db.insert(auditLog).values({
    actorUserId: actor.userId,
    apiKeyId: actor.apiKeyId,
    action,
    targetType,
    targetId,
  });
}
