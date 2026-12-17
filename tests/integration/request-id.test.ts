import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as mcpRoute from "@/app/api/mcp/route";
import { apiRoute } from "@/server/api/handler";
import { metrics } from "@/server/observability/metrics";
import {
  bindAuthToTestDb,
  createTestApiKey,
  createTestUser,
} from "./helpers/auth";
import { setupTestDb } from "./helpers/db";
import { call } from "./helpers/http";

const ctx = setupTestDb();
bindAuthToTestDb(ctx);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Collects what the logger writes to stdout. Other writes pass through. */
function captureLogs() {
  const lines: string[] = [];
  const spy = vi
    .spyOn(process.stdout, "write")
    .mockImplementation((chunk: string | Uint8Array) => {
      lines.push(chunk.toString());
      return true;
    });
  return { lines, spy };
}

afterEach(() => vi.restoreAllMocks());

describe("request id", () => {
  const ok = apiRoute<Record<string, never>>(
    { auth: "public", route: "/api/v1/ok" },
    async () => ({ fine: true }),
  );
  const boom = apiRoute<Record<string, never>>(
    { auth: "public", route: "/api/v1/boom" },
    async () => {
      throw new Error("boom");
    },
  );

  it("returns a UUID when the client sends none", async () => {
    const res = await call(ok, "/api/v1/ok", {});
    expect(res.headers.get("x-request-id")).toMatch(UUID);
  });

  it("reuses a valid X-Request-Id and returns it on an error response", async () => {
    captureLogs();
    const res = await call(
      boom,
      "/api/v1/boom",
      {},
      {
        headers: { "x-request-id": "client-req-1" },
      },
    );
    expect(res.status).toBe(500);
    expect(res.headers.get("x-request-id")).toBe("client-req-1");
  });

  it("puts the id in each log line of the request and no Bearer token", async () => {
    const { lines } = captureLogs();
    await call(
      boom,
      "/api/v1/boom",
      {},
      {
        key: "x",
        headers: { "x-request-id": "log-req-1" },
      },
    );
    const parsed = lines
      .join("")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    expect(parsed.length).toBeGreaterThanOrEqual(2);
    for (const line of parsed) expect(line.requestId).toBe("log-req-1");
    expect(lines.join("")).not.toContain("Bearer x");
  });

  it("records the route template, not the raw path", async () => {
    await call(ok, "/api/v1/ok", {});
    const text = await metrics.registry.metrics();
    expect(text).toMatch(
      /polyshelf_http_request_duration_seconds_count\{method="GET",route="\/api\/v1\/ok",status="200"\} \d+/,
    );
  });

  it("labels with the route option and never with the URL", async () => {
    const plain = apiRoute<{ id: string }>(
      { auth: "public", route: "/api/v1/models/:id/files" },
      async () => ({}),
    );
    await call(
      plain,
      "/api/v1/models/3f2b0c52-0000-4000-8000-000000000000/files",
      { id: "x" },
    );
    const text = await metrics.registry.metrics();
    expect(text).toContain('route="/api/v1/models/:id/files"');
    expect(text).not.toContain("3f2b0c52");
  });

  it("sets the header on an MCP response and counts the tool call", async () => {
    const owner = await createTestUser(ctx.db);
    const key = await createTestApiKey(owner.id, "read");
    const ids: (string | null)[] = [];
    const handlers = {
      GET: mcpRoute.GET,
      POST: mcpRoute.POST,
      DELETE: mcpRoute.DELETE,
    };
    const transport = new StreamableHTTPClientTransport(
      new URL("http://localhost/api/mcp"),
      {
        requestInit: { headers: { authorization: `Bearer ${key.key}` } },
        fetch: async (input, init) => {
          const request = new Request(input, init);
          const handler = handlers[request.method as keyof typeof handlers];
          const res = await handler(request, { params: Promise.resolve({}) });
          ids.push(res.headers.get("x-request-id"));
          return res;
        },
      },
    );
    const client = new Client({ name: "t", version: "1.0.0" });
    await client.connect(transport);
    await client.callTool({ name: "list_categories", arguments: {} });
    await client.close();
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(id).toMatch(UUID);
    expect(await metrics.registry.metrics()).toContain(
      'polyshelf_mcp_tool_calls_total{tool="list_categories",outcome="ok"} 1',
    );
  });
});
