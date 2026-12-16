import { pathToFileURL } from "node:url";
import { getDb } from "@/server/db/client";
import { enqueue, getBoss, queueOptions } from "@/server/queue/boss";
import { JOBS, type JobPayloads } from "@/server/queue/jobs";
import { getStorage } from "@/server/storage/s3";
import { cleanupStaging, purgeDeleted } from "./jobs/cleanup";
import { embedModel } from "./jobs/embed-model";
import { renderThumbnailJob } from "./jobs/render-thumbnail";
import { validateUpload } from "./jobs/validate-upload";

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
  >(JOBS.validateUpload, { includeMetadata: true }, async (jobs) => {
    for (const job of jobs) {
      await validateUpload({ db, storage, enqueue }, job.data, {
        retryCount: job.retryCount,
        retryLimit: job.retryLimit,
      });
    }
  });
  await boss.work<JobPayloads["render-thumbnail"]>(
    JOBS.renderThumbnail,
    async (jobs) => {
      for (const job of jobs)
        await renderThumbnailJob({ db, storage }, job.data);
    },
  );
  await boss.work<JobPayloads["embed-model"]>(JOBS.embedModel, async (jobs) => {
    for (const job of jobs) await embedModel(job.data, db);
  });
  await boss.work(JOBS.cleanupStaging, async () => {
    await cleanupStaging({ db, storage });
  });
  await boss.work(JOBS.purgeDeleted, async () => {
    await purgeDeleted({ db, storage });
  });

  await boss.schedule(JOBS.cleanupStaging, "0 * * * *");
  await boss.schedule(JOBS.purgeDeleted, "0 3 * * *");

  return { stop: () => boss.stop({ graceful: true }) };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const worker = await startWorker();
  console.log("Worker started");
  const shutdown = () => {
    worker.stop().finally(() => process.exit(0));
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
