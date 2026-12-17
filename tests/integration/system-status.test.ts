import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { auditLog } from "@/server/db/schema";
import { getBoss } from "@/server/queue/boss";
import { AppError } from "@/server/services/errors";
import {
  getSystemStatus,
  retryFailedJob,
} from "@/server/services/system-status";
import type { Actor } from "@/server/services/types";
import { createTestUser } from "./helpers/auth";
import { setupTestDb } from "./helpers/db";

const ctx = setupTestDb();

beforeAll(() => {
  process.env.DATABASE_URL = ctx.url;
});
afterAll(async () => {
  await (await getBoss()).stop({ graceful: false });
});

async function newActor(role: "user" | "admin"): Promise<Actor> {
  const u = await createTestUser(ctx.db, { role });
  return {
    userId: u.id,
    role,
    apiKeyId: null,
    permission: "read+write",
    channel: "web",
  };
}

async function code(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
  return null;
}

const URLS = { lokiUrl: "http://loki.test", prometheusUrl: "http://prom.test" };

function okFetch(): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/loki/api/v1/query_range")) {
      const line = JSON.stringify({
        time: 1797501600000,
        level: 50,
        msg: "job failed",
        route: "/api/v1/models",
        requestId: "req-1",
        email: "secret@example.test",
        note: "private note text",
        authorization: "Bearer sk-secret",
      });
      return Response.json({
        status: "success",
        data: { result: [{ stream: {}, values: [["1", line]] }] },
      });
    }
    return Response.json({
      status: "success",
      data: {
        result: [{ metric: { outcome: "ok" }, value: [1, "12.4"] }],
      },
    });
  }) as unknown as typeof fetch;
}

const failFetch = vi.fn(async () => {
  throw new Error("connect refused");
}) as unknown as typeof fetch;

async function makeFailedJob(): Promise<string> {
  // A retry limit of 0 makes the first failure final.
  const boss = await getBoss();
  await boss.createQueue("cleanup-staging");
  await boss.send("cleanup-staging", {}, { retryLimit: 0 });
  const [job] = await boss.fetch("cleanup-staging");
  await boss.fail("cleanup-staging", job.id, { message: "boom" });
  return job.id;
}

describe("system status", () => {
  it("rejects a non-admin", async () => {
    const user = await newActor("user");
    expect(
      await code(getSystemStatus(ctx.db, user, { fetch: okFetch() })),
    ).toBe("forbidden");
    expect(
      await code(retryFailedJob(ctx.db, user, "cleanup-staging", "x")),
    ).toBe("forbidden");
  });

  it("shows queue depth, failed jobs, and mapped Loki and Prometheus data", async () => {
    const admin = await newActor("admin");
    const jobId = await makeFailedJob();
    const status = await getSystemStatus(ctx.db, admin, {
      fetch: okFetch(),
      ...URLS,
    });
    const queue = status.queues.find((q) => q.name === "cleanup-staging");
    expect(queue?.failed).toBe(1);
    expect(status.failedJobs.map((j) => j.id)).toContain(jobId);
    expect(status.errors).toEqual({
      available: true,
      data: [
        {
          time: "2026-12-17T10:00:00.000Z",
          level: "50",
          msg: "job failed",
          route: "/api/v1/models",
          requestId: "req-1",
        },
      ],
    });
    expect(JSON.stringify(status)).not.toContain("secret");
    expect(JSON.stringify(status)).not.toContain("private note");
    expect(status.voyage).toEqual({
      available: true,
      data: [{ outcome: "ok", calls: 12.4 }],
    });
  });

  it("marks Loki and Prometheus unavailable when fetch fails or a URL is missing", async () => {
    const admin = await newActor("admin");
    const failed = await getSystemStatus(ctx.db, admin, {
      fetch: failFetch,
      ...URLS,
    });
    expect(failed.errors).toEqual({ available: false });
    expect(failed.voyage).toEqual({ available: false });
    const missing = await getSystemStatus(ctx.db, admin, { fetch: okFetch() });
    expect(missing.errors).toEqual({ available: false });
    expect(missing.voyage).toEqual({ available: false });
  });

  it("retries a failed job and writes an audit row", async () => {
    const admin = await newActor("admin");
    const jobId = await makeFailedJob();
    await retryFailedJob(ctx.db, admin, "cleanup-staging", jobId);
    const boss = await getBoss();
    const job = await boss.getJobById("cleanup-staging", jobId);
    expect(job?.state).not.toBe("failed");
    const rows = await ctx.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.targetId, jobId));
    expect(rows.map((r) => [r.action, r.actorUserId])).toEqual([
      ["job.retry", admin.userId],
    ]);
  });

  it("rejects a retry for a job that is not failed", async () => {
    const admin = await newActor("admin");
    expect(
      await code(
        retryFailedJob(
          ctx.db,
          admin,
          "cleanup-staging",
          "00000000-0000-4000-8000-000000000000",
        ),
      ),
    ).toBe("not_found");
  });
});
