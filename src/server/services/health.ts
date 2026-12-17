import { sql } from "drizzle-orm";
import type { Db } from "@/server/db/client";
import { getBoss } from "@/server/queue/boss";
import type { Storage } from "@/server/storage/s3";

const CHECK_TIMEOUT_MS = 2000;

/** Resolves true when the check finishes in time. Any error or a timeout gives false, and no error text leaves this module. */
async function passes(check: () => Promise<unknown>): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      check(),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("timeout")),
          CHECK_TIMEOUT_MS,
        );
      }),
    ]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

type Readiness = { postgres: boolean; s3: boolean; queue: boolean };

// Prometheus, the compose healthcheck, and users can probe at once. One shared run keeps a slow dependency from piling up checks.
let inFlight: { db: Db; storage: Storage; run: Promise<Readiness> } | undefined;

export function checkReadiness(db: Db, storage: Storage): Promise<Readiness> {
  if (inFlight?.db === db && inFlight.storage === storage) {
    return inFlight.run;
  }
  const run = (async () => {
    const [postgres, s3, queue] = await Promise.all([
      passes(() => db.execute(sql`select 1`)),
      passes(() => storage.ping()),
      passes(async () => (await getBoss()).getQueues()),
    ]);
    return { postgres, s3, queue };
  })().finally(() => {
    if (inFlight?.run === run) inFlight = undefined;
  });
  inFlight = { db, storage, run };
  return run;
}
