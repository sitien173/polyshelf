import { pathToFileURL } from "node:url";
import { sql } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { type Db, getDb } from "@/server/db/client";
import {
  childLogger,
  errorSummary,
  logger,
} from "@/server/observability/logger";
import { metrics } from "@/server/observability/metrics";
import { startMetricsServer } from "@/server/observability/metrics-server";
import { runWithRequestId } from "@/server/observability/request-context";
import { enqueue, getBoss, queueOptions } from "@/server/queue/boss";
import { JOBS, type JobPayloads } from "@/server/queue/jobs";
import { getStorage } from "@/server/storage/s3";
import { buildKitZip, removeKitZip } from "./jobs/build-kit-zip";
import { cleanupStaging, purgeDeleted } from "./jobs/cleanup";
import { embedModel } from "./jobs/embed-model";
import { renderThumbnailJob } from "./jobs/render-thumbnail";
import { validateUpload } from "./jobs/validate-upload";

const QUEUE_DEPTH_INTERVAL_MS = 15_000;
const WORKER_METRICS_PORT = 9465;

/**
 * Wraps a `boss.work` handler. The job ids are the request id of the run, so each
 * log line from the job carries them. The wrapper times the run, logs the end, and
 * rethrows, so pg-boss still retries.
 */
export function instrumentJob<J extends { id: string }, R>(
  queue: string,
  fn: (jobs: J[]) => Promise<R>,
): (jobs: J[]) => Promise<R> {
  return (jobs) => {
    const jobId = jobs.map((job) => job.id).join(",");
    const log = childLogger({ queue, jobId });
    return runWithRequestId(jobId, async () => {
      const started = performance.now();
      try {
        const result = await fn(jobs);
        const seconds = (performance.now() - started) / 1000;
        metrics.jobDuration.observe({ queue, outcome: "ok" }, seconds);
        log.info({ durationMs: Math.round(seconds * 1000) }, "job done");
        return result;
      } catch (error) {
        const seconds = (performance.now() - started) / 1000;
        metrics.jobDuration.observe({ queue, outcome: "error" }, seconds);
        log.error(
          {
            durationMs: Math.round(seconds * 1000),
            err: errorSummary(error),
          },
          "job failed",
        );
        throw error;
      }
    });
  };
}

/** Reads the queue counts from pg-boss. A failure only logs, because metrics must not stop the worker. */
export async function collectQueueDepth(
  boss: Pick<PgBoss, "getQueues">,
): Promise<void> {
  try {
    for (const q of await boss.getQueues()) {
      metrics.queueDepth.set({ queue: q.name, state: "ready" }, q.readyCount);
      metrics.queueDepth.set(
        { queue: q.name, state: "deferred" },
        q.deferredCount,
      );
      metrics.queueDepth.set({ queue: q.name, state: "active" }, q.activeCount);
      metrics.queueDepth.set({ queue: q.name, state: "failed" }, q.failedCount);
    }
  } catch (error) {
    logger.warn({ err: errorSummary(error) }, "queue depth update failed");
  }
}

/**
 * Reads the age of the oldest queued job for each queue. The pg-boss counts can lag, so this reads the job table.
 * A failure only logs, because metrics must not stop the worker.
 */
export async function collectOldestJobAge(db: Db): Promise<void> {
  try {
    const { rows } = await db.execute<{ name: string; age: number }>(sql`
      select q.name, coalesce(extract(epoch from now() - min(j.created_on)), 0)::float8 as age
      from pgboss.queue q
      left join pgboss.job j on j.name = q.name and j.state in ('created', 'retry')
      group by q.name
    `);
    for (const row of rows) {
      metrics.queueOldestJobAge.set({ queue: row.name }, Number(row.age));
    }
  } catch (error) {
    logger.warn({ err: errorSummary(error) }, "oldest job age update failed");
  }
}

/** Creates the series of each known queue at 0, so `increase` sees the first failure as a change from 0 to 1. */
export function zeroJobFailures(
  queues: readonly string[] = Object.values(JOBS),
) {
  for (const queue of queues) metrics.jobFailures.inc({ queue }, 0);
}

/**
 * Returns a function that counts the jobs that pg-boss marked failed since the last call. It reads the job table,
 * so it also sees failures from the pg-boss supervisor, such as an expiry, that never reach a handler.
 * The start point is the database time at creation, so old failed rows do not count. A run that starts while
 * another run is active does nothing. A failure only logs, and the next run reads the same rows again.
 */
export async function createJobFailureCollector(
  db: Db,
): Promise<() => Promise<void>> {
  let seen: string;
  try {
    const { rows } = await db.execute<{ now: string }>(
      sql`select now()::text as now`,
    );
    seen = rows[0].now;
  } catch (error) {
    logger.warn({ err: errorSummary(error) }, "job failure start failed");
    seen = new Date().toISOString();
  }
  let running = false;
  return async () => {
    if (running) return;
    running = true;
    try {
      // The text form keeps the microseconds of completed_on, so a row never counts twice.
      const { rows } = await db.execute<{
        name: string;
        failed: number;
        last: string;
      }>(sql`
        select name, count(*)::int as failed, max(completed_on)::text as last
        from pgboss.job
        where state = 'failed' and completed_on > ${seen}::timestamptz
        group by name
      `);
      for (const row of rows) {
        metrics.jobFailures.inc({ queue: row.name }, row.failed);
        if (row.last > seen) seen = row.last;
      }
    } catch (error) {
      logger.warn({ err: errorSummary(error) }, "job failure update failed");
    } finally {
      running = false;
    }
  };
}

export async function startWorker(): Promise<{ stop: () => Promise<void> }> {
  const boss = await getBoss();
  const db = getDb();
  const storage = getStorage();

  for (const name of Object.values(JOBS)) {
    // The first createQueue call fixes the options of a queue, so the worker
    // and the producer share queueOptions.
    await boss.createQueue(name, queueOptions(name));
  }

  await boss.work<
    JobPayloads["validate-upload"],
    unknown,
    { includeMetadata: true }
  >(
    JOBS.validateUpload,
    { includeMetadata: true },
    instrumentJob(JOBS.validateUpload, async (jobs) => {
      for (const job of jobs) {
        await validateUpload({ db, storage, enqueue }, job.data, {
          retryCount: job.retryCount,
          retryLimit: job.retryLimit,
        });
      }
    }),
  );
  await boss.work<JobPayloads["render-thumbnail"]>(
    JOBS.renderThumbnail,
    instrumentJob(JOBS.renderThumbnail, async (jobs) => {
      for (const job of jobs)
        await renderThumbnailJob({ db, storage }, job.data);
    }),
  );
  await boss.work<JobPayloads["embed-model"]>(
    JOBS.embedModel,
    instrumentJob(JOBS.embedModel, async (jobs) => {
      for (const job of jobs) await embedModel(job.data, db);
    }),
  );
  // One build at a time, because a ZIP build uses CPU and disk on a small host.
  await boss.work<JobPayloads["build-kit-zip"]>(
    JOBS.buildKitZip,
    { localConcurrency: 1, batchSize: 1 },
    instrumentJob(JOBS.buildKitZip, async (jobs) => {
      for (const job of jobs) {
        await buildKitZip({ db, storage, enqueue }, job.data);
      }
    }),
  );
  await boss.work<JobPayloads["remove-kit-zip"]>(
    JOBS.removeKitZip,
    instrumentJob(JOBS.removeKitZip, async (jobs) => {
      for (const job of jobs) await removeKitZip({ db, storage }, job.data);
    }),
  );
  await boss.work(
    JOBS.cleanupStaging,
    instrumentJob(JOBS.cleanupStaging, async () => {
      await cleanupStaging({ db, storage });
    }),
  );
  await boss.work(
    JOBS.purgeDeleted,
    instrumentJob(JOBS.purgeDeleted, async () => {
      await purgeDeleted({ db, storage });
    }),
  );

  await boss.schedule(JOBS.cleanupStaging, "0 * * * *");
  await boss.schedule(JOBS.purgeDeleted, "0 3 * * *");

  zeroJobFailures();
  const collectJobFailures = await createJobFailureCollector(db);
  const collectQueueMetrics = () => {
    void collectQueueDepth(boss);
    void collectOldestJobAge(db);
    void collectJobFailures();
  };
  collectQueueMetrics();
  const depthTimer = setInterval(collectQueueMetrics, QUEUE_DEPTH_INTERVAL_MS);
  depthTimer.unref();

  return {
    stop: () => {
      clearInterval(depthTimer);
      return boss.stop({ graceful: true });
    },
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  startMetricsServer(WORKER_METRICS_PORT);
  const worker = await startWorker();
  logger.info("Worker started");
  const shutdown = () => {
    worker.stop().finally(() => process.exit(0));
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
