import type { Server } from "node:http";
import { sql } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { GET as healthGet } from "@/app/api/health/route";
import { GET as readyGet } from "@/app/api/ready/route";
import { register } from "@/instrumentation";
import { createDb } from "@/server/db/client";
import { metrics } from "@/server/observability/metrics";
import { startMetricsServer } from "@/server/observability/metrics-server";
import { getBoss } from "@/server/queue/boss";
import { embedTexts } from "@/server/services/embeddings";
import { checkReadiness } from "@/server/services/health";
import { searchModels } from "@/server/services/search";
import {
  collectOldestJobAge,
  collectQueueDepth,
  createJobFailureCollector,
  instrumentJob,
  zeroJobFailures,
} from "@/worker/index";
import { bindAuthToTestDb } from "./helpers/auth";
import { setupTestDb } from "./helpers/db";
import { createTestStorage } from "./helpers/storage";

const ctx = setupTestDb();
bindAuthToTestDb(ctx);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function listening(server: Server): Promise<number> {
  if (!server.listening) {
    await new Promise<void>((resolve) => server.once("listening", resolve));
  }
  const address = server.address();
  return typeof address === "object" && address ? address.port : 0;
}

describe("metrics server", () => {
  const servers: Server[] = [];
  afterAll(() => {
    for (const server of servers) server.close();
  });

  it("serves Prometheus text on GET /metrics and nothing else", async () => {
    const server = startMetricsServer(0);
    servers.push(server);
    const port = await listening(server);
    const res = await fetch(`http://127.0.0.1:${port}/metrics`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    const text = await res.text();
    for (const name of [
      "polyshelf_http_request_duration_seconds",
      "polyshelf_job_duration_seconds",
      "polyshelf_queue_jobs",
      "polyshelf_voyage_calls_total",
    ]) {
      expect(text).toContain(`# TYPE ${name} `);
    }
    expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(404);
    expect(
      (await fetch(`http://127.0.0.1:${port}/metrics`, { method: "POST" }))
        .status,
    ).toBe(404);
  });
});

describe("instrumentation register", () => {
  it("starts the metrics server on 9464 once in the Node.js runtime", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    await register();
    await register();
    const res = await fetch("http://127.0.0.1:9464/metrics");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain(
      "polyshelf_http_request_duration_seconds",
    );
  });

  it("starts no server in the Edge runtime", async () => {
    const g = globalThis as { [k: symbol]: unknown };
    const key = Symbol.for("polyshelf.metricsServer");
    const before = g[key];
    delete g[key];
    vi.stubEnv("NEXT_RUNTIME", "edge");
    await register();
    expect(g[key]).toBeUndefined();
    g[key] = before;
  });
});

describe("worker metrics", () => {
  it("records jobDuration with outcome ok and passes the jobs through", async () => {
    const seen: unknown[] = [];
    const run = instrumentJob("test-ok", async (jobs: { id: string }[]) => {
      seen.push(...jobs);
    });
    await run([{ id: "j1" }]);
    expect(seen).toEqual([{ id: "j1" }]);
    expect(await metrics.registry.metrics()).toMatch(
      /polyshelf_job_duration_seconds_count\{queue="test-ok",outcome="ok"\} 1/,
    );
  });

  it("records outcome error and rethrows so pg-boss can retry", async () => {
    const run = instrumentJob("test-err", async (_jobs: { id: string }[]) => {
      throw new Error("job failed");
    });
    await expect(run([{ id: "j2" }])).rejects.toThrow("job failed");
    expect(await metrics.registry.metrics()).toMatch(
      /polyshelf_job_duration_seconds_count\{queue="test-err",outcome="error"\} 1/,
    );
  });

  it("shows a queue at 0 before its first failure and at 1 after it", async () => {
    const boss = await getBoss();
    const queue = `fail-test-${Date.now()}`;
    await boss.createQueue(queue, { retryLimit: 0 });
    const shared = createDb(process.env.DATABASE_URL as string);
    try {
      zeroJobFailures([queue]);
      const collect = await createJobFailureCollector(shared.db);
      await collect();
      const line = `polyshelf_job_failures_total{queue="${queue}"}`;
      expect(await metrics.registry.metrics()).toContain(`${line} 0\n`);
      await boss.send(queue, { n: 1 });
      const [job] = await boss.fetch(queue);
      await boss.fail(queue, job.id);
      await collect();
      expect(await metrics.registry.metrics()).toContain(`${line} 1\n`);
      await collect();
      expect(await metrics.registry.metrics()).toContain(`${line} 1\n`);
    } finally {
      await boss.deleteQueue(queue);
      await shared.close();
    }
  });

  it("counts a failed row that no handler threw for, and skips rows from before the start", async () => {
    const boss = await getBoss();
    const queue = `fail-row-${Date.now()}`;
    await boss.createQueue(queue, { retryLimit: 0 });
    const shared = createDb(process.env.DATABASE_URL as string);
    try {
      await boss.send(queue, { old: true });
      const [old] = await boss.fetch(queue);
      await boss.fail(queue, old.id);
      const collect = await createJobFailureCollector(shared.db);
      await boss.send(queue, { n: 2 });
      await shared.db.execute(
        sql`update pgboss.job set state = 'failed', completed_on = clock_timestamp() where name = ${queue} and data = '{"n":2}'::jsonb`,
      );
      await collect();
      expect(await metrics.registry.metrics()).toContain(
        `polyshelf_job_failures_total{queue="${queue}"} 1\n`,
      );
    } finally {
      await boss.deleteQueue(queue);
      await shared.close();
    }
  });

  it("does not run two failure queries at once", async () => {
    const execute = vi.fn(async (query: unknown) => {
      void query;
      await new Promise((resolve) => setTimeout(resolve, 30));
      return { rows: [{ now: "2026-01-01 00:00:00+00" }] };
    });
    const collect = await createJobFailureCollector({ execute } as never);
    execute.mockClear();
    await Promise.all([collect(), collect()]);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("sets queueDepth from the pg-boss queue counts", async () => {
    await collectQueueDepth({
      getQueues: async () => [
        {
          name: "embed-model",
          readyCount: 3,
          deferredCount: 1,
          activeCount: 2,
          failedCount: 4,
        },
      ],
    } as never);
    const text = await metrics.registry.metrics();
    expect(text).toContain(
      'polyshelf_queue_jobs{queue="embed-model",state="ready"} 3',
    );
    expect(text).toContain(
      'polyshelf_queue_jobs{queue="embed-model",state="failed"} 4',
    );
  });

  it("sets the oldest queued job age from the pg-boss job table", async () => {
    const boss = await getBoss();
    const queue = `age-test-${Date.now()}`;
    await boss.createQueue(queue);
    await boss.send(queue, { n: 1 });
    const shared = createDb(process.env.DATABASE_URL as string);
    try {
      await shared.db.execute(
        sql`update pgboss.job set created_on = now() - interval '20 minutes' where name = ${queue}`,
      );
      await collectOldestJobAge(shared.db);
      const text = await metrics.registry.metrics();
      const line = text
        .split("\n")
        .find((l) =>
          l.startsWith(
            `polyshelf_queue_oldest_job_age_seconds{queue="${queue}"}`,
          ),
        );
      const age = Number(line?.split(" ")[1]);
      expect(age).toBeGreaterThanOrEqual(1200);
      expect(age).toBeLessThan(1300);
    } finally {
      await boss.deleteQueue(queue);
      await shared.close();
    }
  });

  it("does not throw when the job table query fails", async () => {
    const bad = createDb("postgres://u:p@127.0.0.1:1/none");
    await expect(collectOldestJobAge(bad.db)).resolves.toBeUndefined();
    await bad.close();
  });

  it("does not throw when pg-boss fails", async () => {
    await expect(
      collectQueueDepth({
        getQueues: async () => {
          throw new Error("db down");
        },
      } as never),
    ).resolves.toBeUndefined();
  });
});

describe("voyage and search metrics", () => {
  it("counts a successful Voyage call and records its duration", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "test-key");
    const embedding = Array.from({ length: 1024 }, () => 0.1);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: [{ index: 0, embedding }] })),
    );
    await embedTexts(["a"], "document");
    const text = await metrics.registry.metrics();
    expect(text).toMatch(
      /polyshelf_voyage_calls_total\{kind="document",outcome="ok"\} 1/,
    );
    expect(text).toMatch(
      /polyshelf_voyage_request_duration_seconds_count\{kind="document"\} 1/,
    );
  });

  it("counts a failed Voyage call", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 500 })),
    );
    await expect(embedTexts(["a"], "query")).rejects.toThrow();
    expect(await metrics.registry.metrics()).toMatch(
      /polyshelf_voyage_calls_total\{kind="query",outcome="error"\} 1/,
    );
  });

  it("observes search duration", async () => {
    await searchModels(ctx.db, null, { q: "cube" });
    expect(await metrics.registry.metrics()).toMatch(
      /polyshelf_search_duration_seconds_count\{kind="models"\} 1/,
    );
  });
});

describe("health", () => {
  beforeAll(async () => {
    // The bucket exists only after a first storage call. Create it here, so this file passes alone on a fresh stack.
    const storage = createTestStorage();
    await storage.put(
      "health-test/provision.txt",
      Buffer.from("x"),
      "text/plain",
    );
    await storage.remove("health-test/provision.txt");
  });

  afterAll(async () => {
    await (await getBoss()).stop({ graceful: false });
  });

  it("GET /api/health returns 200 and ok with no dependency check", async () => {
    const res = healthGet();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  it("GET /api/ready returns 200 with all checks true", async () => {
    const res = await readyGet();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ postgres: true, s3: true, queue: true });
  });

  it("checkReadiness reports postgres false for an unreachable database", async () => {
    const bad = createDb("postgres://u:p@127.0.0.1:1/none");
    const result = await checkReadiness(bad.db, createTestStorage());
    await bad.close();
    expect(result.postgres).toBe(false);
    expect(result.s3).toBe(true);
  });

  it("checkReadiness reports s3 false when storage fails", async () => {
    const storage = {
      ...createTestStorage(),
      ping: async () => {
        throw new Error("secret detail");
      },
    };
    const result = await checkReadiness(ctx.db, storage);
    expect(result).toEqual({ postgres: true, s3: false, queue: true });
  });

  it("checkReadiness shares one in-flight run between concurrent calls", async () => {
    let pings = 0;
    const storage = {
      ...createTestStorage(),
      ping: async () => {
        pings += 1;
        await new Promise((resolve) => setTimeout(resolve, 50));
      },
    };
    const results = await Promise.all([
      checkReadiness(ctx.db, storage),
      checkReadiness(ctx.db, storage),
      checkReadiness(ctx.db, storage),
    ]);
    expect(pings).toBe(1);
    for (const result of results) {
      expect(result).toEqual({ postgres: true, s3: true, queue: true });
    }
    await checkReadiness(ctx.db, storage);
    expect(pings).toBe(2);
  });

  it("polyshelf_ready reports each check at scrape time", async () => {
    const { registerReadinessMetric } = await import(
      "@/server/observability/readiness-metric"
    );
    registerReadinessMetric();
    registerReadinessMetric();
    const text = await metrics.registry.metrics();
    for (const check of ["postgres", "s3", "queue"]) {
      expect(text).toContain(`polyshelf_ready{check="${check}"} 1`);
    }
    expect(text.match(/# TYPE polyshelf_ready /g)).toHaveLength(1);
  });

  it("GET /api/ready returns 503 with booleans only when Postgres is down", async () => {
    vi.resetModules();
    vi.stubEnv("DATABASE_URL", "postgres://u:p@127.0.0.1:1/none");
    const route = await import("@/app/api/ready/route");
    const res = await route.GET();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.postgres).toBe(false);
    for (const value of Object.values(body)) {
      expect(typeof value).toBe("boolean");
    }
    expect(JSON.stringify(body)).not.toContain("127.0.0.1");
  });
});
