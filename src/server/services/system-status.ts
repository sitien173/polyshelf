import { sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { getBoss } from "../queue/boss";
import { audit } from "./audit";
import { AppError } from "./errors";
import type { Actor } from "./types";

export type Panel<T> = { available: true; data: T } | { available: false };
export type QueueStatus = {
  name: string;
  queued: number;
  active: number;
  failed: number;
};
export type FailedJob = {
  id: string;
  queue: string;
  createdOn: string;
  retryCount: number;
};
export type ErrorSample = {
  time: string;
  level: string;
  msg: string;
  route: string;
  requestId: string;
};
export type VoyageUsage = { outcome: string; calls: number };
export type SystemStatus = {
  queues: QueueStatus[];
  failedJobs: FailedJob[];
  storageBytes: number;
  errors: Panel<ErrorSample[]>;
  voyage: Panel<VoyageUsage[]>;
};

type Deps = { fetch: typeof fetch; lokiUrl?: string; prometheusUrl?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FETCH_TIMEOUT_MS = 3000;
const FAILED_JOB_LIMIT = 50;
const ERROR_LIMIT = 20;
const LOKI_QUERY = '{service=~"app|worker"} | json | level >= 50';
const PROMETHEUS_QUERY =
  "sum(increase(polyshelf_voyage_calls_total[24h])) by (outcome)";

function assertAdmin(actor: Actor): void {
  if (actor.role !== "admin") {
    throw new AppError("forbidden", "Only an admin can do this");
  }
}

/** Reads one JSON document. Any failure returns undefined, so one panel shows "unavailable". */
async function getJson(
  deps: Deps,
  base: string | undefined,
  path: string,
  params: Record<string, string>,
): Promise<unknown> {
  if (!base) return undefined;
  try {
    const url = new URL(path, base);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }
    const response = await deps.fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) return undefined;
    return await response.json();
  } catch {
    return undefined;
  }
}

const text = (value: unknown): string =>
  typeof value === "string" ? value : "";

/** Keeps 5 named fields of a log line. The raw line never leaves this function. */
function toErrorSample(line: unknown): ErrorSample | null {
  if (typeof line !== "string") return null;
  try {
    const parsed = JSON.parse(line);
    if (typeof parsed !== "object" || parsed === null) return null;
    return {
      time:
        typeof parsed.time === "number"
          ? new Date(parsed.time).toISOString()
          : text(parsed.time),
      level:
        typeof parsed.level === "number"
          ? String(parsed.level)
          : text(parsed.level),
      msg: text(parsed.msg),
      route: text(parsed.route),
      requestId: text(parsed.requestId),
    };
  } catch {
    return null;
  }
}

async function loadErrors(deps: Deps): Promise<Panel<ErrorSample[]>> {
  const body = (await getJson(deps, deps.lokiUrl, "/loki/api/v1/query_range", {
    query: LOKI_QUERY,
    limit: String(ERROR_LIMIT),
    direction: "backward",
    start: String((Date.now() - 24 * 3600 * 1000) * 1_000_000),
  })) as
    | {
        data?: { result?: { values?: unknown[][] }[] };
      }
    | undefined;
  const streams = body?.data?.result;
  if (!Array.isArray(streams)) return { available: false };
  const samples = streams
    .flatMap((s) => s.values ?? [])
    .map((v) => toErrorSample(v[1]))
    .filter((s): s is ErrorSample => s !== null)
    .slice(0, ERROR_LIMIT);
  return { available: true, data: samples };
}

async function loadVoyage(deps: Deps): Promise<Panel<VoyageUsage[]>> {
  const body = (await getJson(deps, deps.prometheusUrl, "/api/v1/query", {
    query: PROMETHEUS_QUERY,
  })) as
    | {
        data?: {
          result?: { metric?: { outcome?: string }; value?: unknown[] }[];
        };
      }
    | undefined;
  const result = body?.data?.result;
  if (!Array.isArray(result)) return { available: false };
  return {
    available: true,
    data: result.map((r) => ({
      outcome: r.metric?.outcome ?? "unknown",
      calls: Number(r.value?.[1]) || 0,
    })),
  };
}

export async function getSystemStatus(
  db: Db,
  actor: Actor,
  deps: Deps,
): Promise<SystemStatus> {
  assertAdmin(actor);
  const [queues, failed, storage, errors, voyage] = await Promise.all([
    // Counts come from the job table. getQueues() counts can lag until the next monitor pass.
    db.execute<{
      name: string;
      queued: number;
      active: number;
      failed: number;
    }>(
      sql`select name,
        count(*) filter (where state in ('created', 'retry'))::int as queued,
        count(*) filter (where state = 'active')::int as active,
        count(*) filter (where state = 'failed')::int as failed
      from pgboss.job group by name order by name`,
    ),
    db.execute<{
      id: string;
      name: string;
      created_on: Date;
      retry_count: number;
    }>(
      sql`select id, name, created_on, retry_count from pgboss.job where state = 'failed' order by created_on desc limit ${FAILED_JOB_LIMIT}`,
    ),
    db.execute<{ total: string | null }>(
      sql`select (
        coalesce((select sum(size_bytes) from model_file), 0)
        + coalesce((select sum(size_bytes) from model_media), 0)
        + coalesce((select sum(size_bytes) from request_media), 0)
        + coalesce((select sum(zip_size_bytes) from kit), 0)
      )::text as total`,
    ),
    loadErrors(deps),
    loadVoyage(deps),
  ]);
  return {
    queues: queues.rows,
    failedJobs: failed.rows.map((j) => ({
      id: j.id,
      queue: j.name,
      createdOn: new Date(j.created_on).toISOString(),
      retryCount: j.retry_count,
    })),
    storageBytes: Number(storage.rows[0]?.total ?? 0),
    errors,
    voyage,
  };
}

export async function retryFailedJob(
  db: Db,
  actor: Actor,
  queue: string,
  jobId: string,
): Promise<void> {
  assertAdmin(actor);
  if (!UUID.test(jobId)) throw new AppError("not_found", "Job not found");
  const found = await db.execute(
    sql`select 1 from pgboss.job where name = ${queue} and id = ${jobId}::uuid and state = 'failed'`,
  );
  if (found.rows.length === 0) {
    throw new AppError("not_found", "Failed job not found");
  }
  const boss = await getBoss();
  await boss.retry(queue, jobId);
  await audit(db, actor, "job.retry", "job", jobId);
}
