import { readFileSync } from "node:fs";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import * as mcpRoute from "@/app/api/mcp/route";
import * as loginRoute from "@/app/api/test/login/route";
import { apiRoute, errorResponse } from "@/server/api/handler";
import { getAuth } from "@/server/auth/auth";
import { downloadEvent } from "@/server/db/schema";
import type { JobPayloads } from "@/server/queue/jobs";
import { completeUpload, createUpload } from "@/server/services/files";
import { createModel } from "@/server/services/models";
import * as schemas from "@/server/services/schemas";
import type { Actor } from "@/server/services/types";
import { validateUpload } from "@/worker/jobs/validate-upload";
import {
  bindAuthToTestDb,
  createTestApiKey,
  createTestUser,
} from "./helpers/auth";
import { setupTestDb } from "./helpers/db";
import { call } from "./helpers/http";
import { createTestStorage, putToUrl } from "./helpers/storage";

const enqueue = vi.hoisted(() =>
  vi.fn(async (_name: string, _payload: unknown) => undefined),
);
vi.mock("@/server/queue/boss", () => ({ enqueue }));

const ctx = setupTestDb();
bindAuthToTestDb(ctx);
const storage = createTestStorage();

const TOOLS = [
  "search_models",
  "list_models",
  "get_model",
  "download_model",
  "request_new_model",
  "list_requests",
  "claim_request",
  "fulfill_request",
  "cancel_request",
  "upload_model",
  "complete_upload",
  "update_model",
  "delete_model",
  "list_categories",
  "create_category",
];

const cube = () =>
  readFileSync(new URL("../fixtures/cube.glb", import.meta.url));

// A parsed tool result has no fixed shape.
// biome-ignore lint/suspicious/noExplicitAny: test helper
type Json = any;

/** Opens an MCP client on the route handler. No network port is used. */
async function connect(key: string) {
  const handlers = {
    GET: mcpRoute.GET,
    POST: mcpRoute.POST,
    DELETE: mcpRoute.DELETE,
  };
  const transport = new StreamableHTTPClientTransport(
    new URL("http://localhost/api/mcp"),
    {
      requestInit: { headers: { authorization: `Bearer ${key}` } },
      fetch: (input, init) => {
        const request = new Request(input, init);
        const handler = handlers[request.method as keyof typeof handlers];
        return handler(request, { params: Promise.resolve({}) });
      },
    },
  );
  const client = new Client({ name: "test-client", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

/** Calls a tool. Returns the parsed JSON text and the isError flag. */
async function tool(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
): Promise<{ isError: boolean; data: Json }> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text: string }[];
  return {
    isError: result.isError === true,
    data: JSON.parse(content[0].text),
  };
}

async function setupUser(permission: "read" | "read+write" = "read+write") {
  const owner = await createTestUser(ctx.db);
  const key = await createTestApiKey(owner.id, permission);
  const actor: Actor = {
    userId: owner.id,
    role: "user",
    apiKeyId: null,
    permission: "read+write",
    channel: "web",
  };
  return { owner, key: key.key, actor };
}

/** Uploads the cube through the services and runs the validate job inline. */
async function readyModel(actor: Actor, title: string) {
  const created = await createModel(ctx.db, actor, { title });
  const body = cube();
  const up = await createUpload(ctx.db, storage, actor, created.id, {
    kind: "glb",
    filename: "cube.glb",
    sizeBytes: body.length,
    contentType: "model/gltf-binary",
  });
  expect((await putToUrl(up.uploadUrl, body, up.headers)).ok).toBe(true);
  await completeUpload(ctx.db, storage, actor, created.id, up.uploadId, {
    enqueue,
  });
  await validateUpload(
    { db: ctx.db, storage, enqueue },
    { modelId: created.id, uploadId: up.uploadId, target: up.target },
  );
  return created;
}

describe("carried debt from phase 8", () => {
  it("maps only a req.json() parse error to invalid_input", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const bad = apiRoute<Record<string, never>>({ auth: "public" }, async () =>
      JSON.parse("{nope"),
    );
    const res = await call(bad, "/x", {});
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("internal");
    expect(errorResponse(new SyntaxError("x")).status).toBe(500);
  });

  it("still maps a malformed request body to invalid_input", async () => {
    const parse = apiRoute<Record<string, never>>(
      { auth: "public" },
      async (c) => c.req.json(),
    );
    const res = await call(parse, "/x", {}, { method: "POST", body: "{nope" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
  });

  it("defines the REST input schemas in services/schemas", () => {
    for (const name of [
      "searchQuery",
      "relatedQuery",
      "reportInput",
      "createCategoryInput",
      "listTagsQuery",
      "listRequestsQuery",
      "createRequestInput",
      "fulfillRequestInput",
    ]) {
      expect(schemas, name).toHaveProperty(name);
    }
  });
});

describe("MCP route auth", () => {
  const initialize = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "raw", version: "1" },
    },
  };
  const headers = {
    accept: "application/json, text/event-stream",
    "content-type": "application/json",
  };
  const post = (extra: Record<string, string> = {}) =>
    mcpRoute.POST(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: { ...headers, ...extra },
        body: JSON.stringify(initialize),
      }),
      { params: Promise.resolve({}) },
    );

  it("returns 401 without a key", async () => {
    expect((await post()).status).toBe(401);
  });

  it("returns 401 for a bad key", async () => {
    expect((await post({ authorization: "Bearer mlk_nope" })).status).toBe(401);
  });

  it("returns 401 for a real session cookie without a key", async () => {
    const login = await loginRoute.POST(
      new Request("http://localhost/api/test/login", {
        method: "POST",
        body: JSON.stringify({
          email: "cookie-only@example.test",
          name: "Cookie Only",
        }),
      }),
    );
    expect(login.status).toBe(200);
    const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
    expect(cookie).toMatch(/session_token=/);
    // The same cookie is a valid session for the web actor.
    const session = await getAuth().api.getSession({
      headers: new Headers({ cookie }),
    });
    expect(session?.user.email).toBe("cookie-only@example.test");
    const res = await post({ cookie });
    expect(res.status).toBe(401);
  });

  it("returns 401 on GET and DELETE without a key", async () => {
    for (const handler of [mcpRoute.GET, mcpRoute.DELETE]) {
      const res = await handler(
        new Request("http://localhost/api/mcp", {
          method: handler === mcpRoute.GET ? "GET" : "DELETE",
          headers: { accept: "text/event-stream" },
        }),
        { params: Promise.resolve({}) },
      );
      expect(res.status).toBe(401);
    }
  });
});

describe("MCP tools", () => {
  it("lists exactly the 15 tools, each with a description and no URL input", async () => {
    const { key } = await setupUser("read");
    const client = await connect(key);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...TOOLS].sort());
    for (const t of tools) {
      expect(t.description?.length, t.name).toBeGreaterThan(10);
      const props = Object.keys(
        (t.inputSchema as { properties?: object }).properties ?? {},
      );
      expect(
        props.filter((p) => /url|uri|link/i.test(p)),
        t.name,
      ).toEqual([]);
    }
    const upload = tools.find(
      (t) => t.name === "upload_model",
    ) as (typeof tools)[number];
    const files = (
      upload.inputSchema as unknown as {
        properties: { files: { minItems: number; maxItems: number } };
      }
    ).properties.files;
    expect([files.minItems, files.maxItems]).toEqual([1, 10]);
    await client.close();
  });

  it("lets a read key search and download, and refuses upload_model with forbidden", async () => {
    const owner = await setupUser();
    const created = await readyModel(owner.actor, "Mcp Read Cube");
    const reader = await setupUser("read");
    const client = await connect(reader.key);

    const found = await tool(client, "search_models", { q: "Mcp Read Cube" });
    expect(found.isError).toBe(false);
    expect(found.data.items.map((m: Json) => m.id)).toContain(created.id);

    const dl = await tool(client, "download_model", {
      model: created.id,
      format: "glb",
    });
    expect(dl.isError).toBe(false);
    expect(dl.data.url).toMatch(/^http/);
    expect(dl.data.sizeBytes).toBe(cube().length);
    expect(dl.data.sha256).toMatch(/^[0-9a-f]{64}$/);
    const events = await ctx.db
      .select()
      .from(downloadEvent)
      .where(eq(downloadEvent.modelId, created.id));
    expect(events.map((e) => e.channel)).toEqual(["mcp"]);
    expect(events[0].userId).toBe(reader.owner.id);

    const denied = await tool(client, "upload_model", {
      title: "Nope",
      files: [
        {
          kind: "glb",
          filename: "a.glb",
          sizeBytes: 10,
          contentType: "model/gltf-binary",
        },
      ],
    });
    expect(denied.isError).toBe(true);
    expect(denied.data.code).toBe("forbidden");
    await client.close();
  });

  it("returns an isError result with a code for a service error", async () => {
    const { key } = await setupUser();
    const client = await connect(key);
    const missing = await tool(client, "get_model", {
      model: "no-such-model-slug",
    });
    expect(missing.isError).toBe(true);
    expect(missing.data.code).toBe("not_found");
    await client.close();
  });

  it("returns isError for input that fails the schema", async () => {
    const { key } = await setupUser();
    const client = await connect(key);
    const result = await client.callTool({
      name: "download_model",
      arguments: { model: "x", format: "exe" },
    });
    expect(result.isError).toBe(true);
    await client.close();
  });

  it("runs the request queue and keeps each request on its own actor", async () => {
    const requester = await setupUser();
    const builder = await setupUser();
    const a = await connect(requester.key);
    const b = await connect(builder.key);

    const made = await tool(a, "request_new_model", {
      title: "Mcp request",
      prompt: "A small red barn",
      category: "Mcp Barns",
    });
    expect(made.isError).toBe(false);
    expect(made.data.apiKeyId).toBeUndefined();
    const id = made.data.id;

    const mineA = await tool(a, "list_requests", { mine: "true" });
    const mineB = await tool(b, "list_requests", { mine: "true" });
    expect(mineA.data.items.map((r: Json) => r.id)).toContain(id);
    expect(mineB.data.items.map((r: Json) => r.id)).not.toContain(id);
    const mineBool = await tool(b, "list_requests", { mine: true });
    expect(mineBool.isError).toBe(false);
    expect(mineBool.data.items.map((r: Json) => r.id)).not.toContain(id);
    const ownBool = await tool(a, "list_requests", { mine: true });
    expect(ownBool.data.items.map((r: Json) => r.id)).toContain(id);

    expect((await tool(b, "claim_request", { id })).data.status).toBe(
      "claimed",
    );
    const barn = await readyModel(builder.actor, "Mcp Barn");
    const done = await tool(b, "fulfill_request", { id, model: barn.id });
    expect(done.isError).toBe(false);
    expect(done.data.status).toBe("fulfilled");

    const other = await tool(a, "request_new_model", {
      title: "Mcp cancel",
      prompt: "Never mind",
    });
    const cancelled = await tool(a, "cancel_request", { id: other.data.id });
    expect(cancelled.data.status).toBe("cancelled");
    await a.close();
    await b.close();
  });

  it("creates and lists categories", async () => {
    const { key } = await setupUser();
    const client = await connect(key);
    const made = await tool(client, "create_category", { name: "Mcp Gadgets" });
    expect(made.data.slug).toBe("mcp-gadgets");
    const again = await tool(client, "create_category", {
      name: "Mcp Gadgets",
    });
    expect(again.data.id).toBe(made.data.id);
    const list = await tool(client, "list_categories");
    expect(list.data.items.map((c: Json) => c.slug)).toContain("mcp-gadgets");
    await client.close();
  });

  it("updates, lists, and deletes an own model and refuses another user", async () => {
    const owner = await setupUser();
    const stranger = await setupUser();
    const created = await readyModel(owner.actor, "Mcp Editable");
    const mine = await connect(owner.key);
    const theirs = await connect(stranger.key);

    const edited = await tool(mine, "update_model", {
      model: created.id,
      changes: { description: "Edited by an agent" },
    });
    expect(edited.data.description).toBe("Edited by an agent");
    const listed = await tool(mine, "list_models", { owner: owner.owner.id });
    expect(listed.data.items.map((m: Json) => m.id)).toContain(created.id);
    expect(
      (await tool(theirs, "delete_model", { model: created.id })).data.code,
    ).toBe("forbidden");

    expect(
      (await tool(mine, "delete_model", { model: created.id })).data,
    ).toEqual({ deleted: true });
    expect(
      (
        await tool(mine, "update_model", {
          model: created.id,
          changes: { description: "Again" },
        })
      ).data.code,
    ).toBe("not_found");
    const after = await tool(mine, "list_models", { owner: owner.owner.id });
    expect(after.data.items.map((m: Json) => m.id)).not.toContain(created.id);
    await mine.close();
    await theirs.close();
  });
});

describe("agent upload flow", () => {
  it("uploads through upload_model, PUT, and complete_upload, then the model is ready", async () => {
    const { key } = await setupUser();
    const client = await connect(key);
    const body = cube();

    const started = await tool(client, "upload_model", {
      title: "Mcp Upload Cube",
      description: "Made by an agent",
      files: [
        {
          kind: "glb",
          filename: "cube.glb",
          sizeBytes: body.length,
          contentType: "model/gltf-binary",
        },
      ],
    });
    expect(started.isError).toBe(false);
    const { model, uploads } = started.data;
    expect(model.status).toBe("draft");
    expect(uploads).toHaveLength(1);

    const put = await putToUrl(uploads[0].uploadUrl, body, uploads[0].headers);
    expect(put.ok).toBe(true);

    enqueue.mockClear();
    const completed = await tool(client, "complete_upload", {
      model: model.id,
      uploadId: uploads[0].uploadId,
    });
    expect(completed.data).toEqual({ status: "processing" });
    const job = enqueue.mock.calls.find((c) => c[0] === "validate-upload");
    expect(job).toBeDefined();
    await validateUpload(
      { db: ctx.db, storage, enqueue },
      job?.[1] as JobPayloads["validate-upload"],
    );

    const after = await tool(client, "get_model", { model: model.id });
    expect(after.data.status).toBe("ready");
    expect(after.data.files.map((f: Json) => f.kind)).toContain("glb");
    await client.close();
  });

  it("deletes the draft model when a file entry is rejected", async () => {
    const { key } = await setupUser();
    const client = await connect(key);
    const result = await tool(client, "upload_model", {
      title: "Mcp Bad Upload",
      files: [
        {
          kind: "glb",
          filename: "cube.exe",
          sizeBytes: 100,
          contentType: "model/gltf-binary",
        },
      ],
    });
    expect(result.isError).toBe(true);
    expect(result.data.code).toBe("invalid_input");
    const found = await tool(client, "list_models", {});
    expect(found.data.items.map((m: Json) => m.title)).not.toContain(
      "Mcp Bad Upload",
    );
    await client.close();
  });
});
