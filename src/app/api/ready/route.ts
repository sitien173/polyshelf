import { getDb } from "@/server/db/client";
import { checkReadiness } from "@/server/services/health";
import { getStorage } from "@/server/storage/s3";

export const dynamic = "force-dynamic";

/** Returns booleans only. An error message could leak a host name or a path. */
export async function GET(): Promise<Response> {
  const checks = await checkReadiness(getDb(), getStorage());
  const ready = checks.postgres && checks.s3 && checks.queue;
  return Response.json(checks, { status: ready ? 200 : 503 });
}
