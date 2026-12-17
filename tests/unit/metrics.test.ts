import { afterEach, describe, expect, it, vi } from "vitest";

// The embeddings module loads inside each test. An earlier test resets the module cache, and the gauge reads the current copy.
async function embeddings() {
  return import("@/server/services/embeddings");
}

afterEach(async () => {
  (await embeddings()).resetEmbeddingState();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("metrics registry", () => {
  it("registers each Polyshelf metric", async () => {
    const { metrics } = await import("@/server/observability/metrics");
    const text = await metrics.registry.metrics();
    for (const name of [
      "polyshelf_http_request_duration_seconds",
      "polyshelf_mcp_tool_calls_total",
      "polyshelf_job_duration_seconds",
      "polyshelf_job_failures_total",
      "polyshelf_queue_jobs",
      "polyshelf_queue_oldest_job_age_seconds",
      "polyshelf_voyage_calls_total",
      "polyshelf_voyage_request_duration_seconds",
      "polyshelf_search_duration_seconds",
      "polyshelf_voyage_circuit_open",
    ]) {
      expect(text).toContain(`# TYPE ${name} `);
    }
  });

  it("allows a repeated import and keeps one registry", async () => {
    const first = (await import("@/server/observability/metrics")).metrics;
    vi.resetModules();
    const second = (await import("@/server/observability/metrics")).metrics;
    expect(second.registry).toBe(first.registry);
    second.mcpToolCalls.inc({ tool: "t", outcome: "ok" });
    expect(await second.registry.metrics()).toContain(
      'polyshelf_mcp_tool_calls_total{tool="t",outcome="ok"} 1',
    );
  });
});

describe("voyage circuit gauge", () => {
  async function gauge(): Promise<string | undefined> {
    const { metrics } = await import("@/server/observability/metrics");
    return (await metrics.registry.metrics())
      .split("\n")
      .find((l) => l.startsWith("polyshelf_voyage_circuit_open "));
  }

  it("reads the breaker at scrape time and shows expiry without a new request", async () => {
    expect(await gauge()).toBe("polyshelf_voyage_circuit_open 0");
    vi.stubEnv("VOYAGE_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 500 })),
    );
    const { getQueryEmbedding } = await embeddings();
    for (const q of ["a", "b", "c"]) await getQueryEmbedding(q);
    expect(await gauge()).toBe("polyshelf_voyage_circuit_open 1");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 61_000);
    expect(await gauge()).toBe("polyshelf_voyage_circuit_open 0");
  });

  it("shows a breaker that another copy of the embeddings module opened", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 500 })),
    );
    const opener = await embeddings();
    for (const q of ["d", "e", "f"]) await opener.getQueryEmbedding(q);
    // Next.js builds the instrumentation and the routes as separate bundles. A new module graph stands in for the second bundle.
    vi.resetModules();
    expect(await gauge()).toBe("polyshelf_voyage_circuit_open 1");
  });
});
