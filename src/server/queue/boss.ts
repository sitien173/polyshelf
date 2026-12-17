import { PgBoss } from "pg-boss";
import { getEnv } from "@/lib/env";
import { errorSummary, logger } from "@/server/observability/logger";
import type { JobPayloads } from "./jobs";

let started: Promise<PgBoss> | undefined;

export function getBoss(): Promise<PgBoss> {
  started ??= (async () => {
    const boss = new PgBoss(getEnv().DATABASE_URL);
    boss.on("error", (error) =>
      logger.error({ err: errorSummary(error) }, "pg-boss error"),
    );
    await boss.start();
    return boss;
  })().catch((error) => {
    started = undefined;
    throw error;
  });
  return started;
}

const queues = new Set<string>();

/**
 * The default "standard" policy ignores singletonKey. "short" keeps at most one
 * queued job for each key, and a running job does not block a new one, so an
 * edit during an embedding still queues a fresh job. Queues that always pass a
 * key use it. The others keep "standard", because "short" would merge every
 * keyless job into one.
 */
const KEYED_QUEUES = new Set<keyof JobPayloads>([
  "embed-model",
  "validate-upload",
  "build-kit-zip",
]);

/**
 * Queue options for createQueue. The producer and the worker both call it, so
 * the policy and the retry settings of a queue stay the same on both sides.
 * Voyage AI failures retry 5 times with exponential backoff from 30 seconds.
 * A transient storage error in validate-upload retries 3 times from 10 seconds.
 * A kit ZIP build of 2 GiB can run longer than the default 15 minutes, so
 * build-kit-zip may be active for 1 hour. It retries twice from 60 seconds.
 */
export function queueOptions(name: string): {
  policy?: "short";
  retryLimit?: number;
  retryDelay?: number;
  retryBackoff?: boolean;
  expireInSeconds?: number;
} {
  return {
    ...(KEYED_QUEUES.has(name as keyof JobPayloads)
      ? { policy: "short" as const }
      : {}),
    ...(name === "embed-model"
      ? { retryLimit: 5, retryDelay: 30, retryBackoff: true }
      : {}),
    ...(name === "validate-upload"
      ? { retryLimit: 3, retryDelay: 10, retryBackoff: true }
      : {}),
    ...(name === "build-kit-zip"
      ? {
          retryLimit: 2,
          retryDelay: 60,
          retryBackoff: true,
          expireInSeconds: 3600,
        }
      : {}),
  };
}

export async function enqueue<N extends keyof JobPayloads>(
  name: N,
  payload: JobPayloads[N],
  opts?: { singletonKey?: string; startAfter?: number },
): Promise<void> {
  const boss = await getBoss();
  if (!queues.has(name)) {
    await boss.createQueue(name, queueOptions(name));
    queues.add(name);
  }
  await boss.send(name, payload, opts);
}

export type Enqueue = typeof enqueue;
