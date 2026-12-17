import { Counter, Gauge, Histogram, Registry } from "prom-client";

const SECONDS = [0.005, 0.025, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
const JOB_SECONDS = [0.1, 0.5, 1, 5, 15, 60, 300];

function create() {
  const registry = new Registry();
  return {
    registry,
    httpDuration: new Histogram({
      name: "polyshelf_http_request_duration_seconds",
      help: "HTTP request duration by route template.",
      labelNames: ["method", "route", "status"] as const,
      buckets: SECONDS,
      registers: [registry],
    }),
    mcpToolCalls: new Counter({
      name: "polyshelf_mcp_tool_calls_total",
      help: "MCP tool calls.",
      labelNames: ["tool", "outcome"] as const,
      registers: [registry],
    }),
    jobDuration: new Histogram({
      name: "polyshelf_job_duration_seconds",
      help: "Worker job duration.",
      labelNames: ["queue", "outcome"] as const,
      buckets: JOB_SECONDS,
      registers: [registry],
    }),
    jobFailures: new Counter({
      name: "polyshelf_job_failures_total",
      help: "Jobs that failed for the last time. A job that pg-boss retries is not counted.",
      labelNames: ["queue"] as const,
      registers: [registry],
    }),
    queueDepth: new Gauge({
      name: "polyshelf_queue_jobs",
      help: "Jobs in each queue by state.",
      labelNames: ["queue", "state"] as const,
      registers: [registry],
    }),
    queueOldestJobAge: new Gauge({
      name: "polyshelf_queue_oldest_job_age_seconds",
      help: "Age of the oldest queued job in each queue. 0 when the queue is empty.",
      labelNames: ["queue"] as const,
      registers: [registry],
    }),
    voyageCalls: new Counter({
      name: "polyshelf_voyage_calls_total",
      help: "Voyage AI calls.",
      labelNames: ["kind", "outcome"] as const,
      registers: [registry],
    }),
    voyageDuration: new Histogram({
      name: "polyshelf_voyage_request_duration_seconds",
      help: "Voyage AI call duration.",
      labelNames: ["kind"] as const,
      buckets: SECONDS,
      registers: [registry],
    }),
    voyageCircuitOpen: new Gauge({
      name: "polyshelf_voyage_circuit_open",
      help: "1 while the Voyage AI circuit breaker is open, else 0.",
      registers: [registry],
      // The scrape reads the breaker, so an expiry shows without a new request.
      // It reads the shared state on globalThis, because the app bundles each hold their own copy of the embeddings module.
      collect() {
        const breaker = (globalThis as { [key: symbol]: unknown })[
          Symbol.for("polyshelf.voyageBreaker")
        ] as { openUntil: number } | undefined;
        this.set(breaker && Date.now() < breaker.openUntil ? 1 : 0);
      },
    }),
    searchDuration: new Histogram({
      name: "polyshelf_search_duration_seconds",
      help: "Search duration.",
      labelNames: ["kind"] as const,
      buckets: SECONDS,
      registers: [registry],
    }),
  };
}

// Hot reload and repeated imports must not register a metric twice.
const key = Symbol.for("polyshelf.metrics");
const g = globalThis as { [key]?: ReturnType<typeof create> };
g[key] ??= create();
export const metrics = g[key];
