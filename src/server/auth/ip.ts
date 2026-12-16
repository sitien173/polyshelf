import { createHash } from "node:crypto";
import { getEnv } from "@/lib/env";

/** Caddy sets `x-forwarded-for`. The raw IP is never stored or returned. */
export function hashIp(headers: Headers): string {
  const ip = headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  return createHash("sha256")
    .update(`${getEnv().IP_HASH_SALT}:${ip}`)
    .digest("hex");
}
