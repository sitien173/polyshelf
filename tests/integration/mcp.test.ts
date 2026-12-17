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
  "update_request",
  "complete_request_upload",
  "upload_model",
  "complete_upload",
  "update_model",
  "delete_model",
  "list_my_models",
  "get_upload_status",
  "delete_file",
  "delete_media",
  "set_thumbnail",
  "list_categories",
  "create_category",
  "create_kit",
  "update_kit",
  "delete_kit",
  "get_kit",
  "list_kits",
  "search_kits",
  "add_kit_models",
  "remove_kit_models",
  "reorder_kit_models",
  "download_kit",
  "create_collection",
  "update_collection",
  "delete_collection",
  "get_collection",
  "list_my_collections",
  "search_collections",
  "add_collection_models",
  "remove_collection_models",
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
    const bad = apiRoute<Record<string, never>>(
      { auth: "public", route: "/test" },
      async () => JSON.parse("{nope"),
    );
    const res = await call(bad, "/x", {});
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("internal");
    expect(errorResponse(new SyntaxError("x")).status).toBe(500);
  });

  it("still maps a malformed request body to invalid_input", async () => {
    const parse = apiRoute<Record<string, never>>(
      { auth: "public", route: "/test" },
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
  it("lists exactly the registered tools, each with a description and no URL input", async () => {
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
    const hit = found.data.items.find((m: Json) => m.id === created.id);
    expect(hit.snippet).toBe("Mcp Read Cube");
    expect(hit.highlights).toEqual([
      [0, 3],
      [4, 8],
      [9, 13],
    ]);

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

  it("keeps the request note private and limits update_request to the requester", async () => {
    const requester = await setupUser();
    const stranger = await setupUser();
    const readOnly = await setupUser("read");
    const a = await connect(requester.key);
    const b = await connect(stranger.key);
    const made = await tool(a, "request_new_model", {
      title: "Noted",
      prompt: "p",
      note: "mcp secret",
    });
    expect(made.data.note).toBe("mcp secret");
    expect(made.data.uploads).toEqual([]);
    const id = made.data.id;

    const own = await tool(a, "list_requests", { mine: true });
    expect(own.data.items.find((r: Json) => r.id === id).note).toBe(
      "mcp secret",
    );
    const theirs = await tool(b, "list_requests", {});
    const row = theirs.data.items.find((r: Json) => r.id === id);
    expect(row).toBeDefined();
    expect("note" in row).toBe(false);
    expect(JSON.stringify(theirs.data)).not.toContain("mcp secret");

    const denied = await tool(b, "update_request", { id, title: "No" });
    expect(denied.isError).toBe(true);
    expect(denied.data.code).toBe("forbidden");
    const ro = await connect(readOnly.key);
    expect(
      (await tool(ro, "update_request", { id, title: "No" })).isError,
    ).toBe(true);

    const ok = await tool(a, "update_request", { id, note: "changed" });
    expect(ok.isError).toBe(false);
    expect(ok.data.note).toBe("changed");
    expect(ok.data.uploads).toEqual([]);

    const claimed = await tool(b, "claim_request", { id });
    expect(claimed.data.note).toBe("changed");
    const late = await tool(a, "update_request", { id, title: "Late" });
    expect(late.data.code).toBe("conflict");
    expect(
      (await tool(a, "list_requests", { mine: true })).data.items[0].title,
    ).toBe("Noted");
    await a.close();
    await b.close();
    await ro.close();
  });

  it("issues image upload URLs and rejects a sixth image", async () => {
    const requester = await setupUser();
    const a = await connect(requester.key);
    const image = {
      filename: "a.png",
      sizeBytes: 100,
      contentType: "image/png",
    };
    // The tool schema stops a sixth image before the service runs.
    const six = await a.callTool({
      name: "request_new_model",
      arguments: {
        title: "Six",
        prompt: "p",
        images: Array.from({ length: 6 }, () => image),
      },
    });
    expect(six.isError).toBe(true);
    const made = await tool(a, "request_new_model", {
      title: "Imgs",
      prompt: "p",
      images: [image, image],
    });
    expect(made.data.uploads).toHaveLength(2);
    const { uploadId, url } = made.data.uploads[0];
    expect(
      (
        await putToUrl(url, Buffer.alloc(100, 1), {
          "Content-Type": "image/png",
        })
      ).ok,
    ).toBe(true);
    const done = await tool(a, "complete_request_upload", {
      id: made.data.id,
      uploadId,
    });
    expect(done.isError).toBe(false);
    expect(done.data.status).toBe("pending");
    const over = await tool(a, "update_request", {
      id: made.data.id,
      images: [image, image, image, image],
    });
    expect(over.data.code).toBe("invalid_input");
    await a.close();
  });

  it("refuses a read key of the requester for image reservation and completion", async () => {
    const requester = await setupUser();
    const readKey = await createTestApiKey(requester.owner.id, "read");
    const rw = await connect(requester.key);
    const ro = await connect(readKey.key);
    const image = {
      filename: "a.png",
      sizeBytes: 100,
      contentType: "image/png",
    };
    const made = await tool(rw, "request_new_model", {
      title: "Read key",
      prompt: "p",
      images: [image],
    });
    const id = made.data.id;
    const { uploadId } = made.data.uploads[0];
    const before = enqueue.mock.calls.length;

    const complete = await tool(ro, "complete_request_upload", {
      id,
      uploadId,
    });
    expect(complete.isError).toBe(true);
    expect(complete.data.code).toBe("forbidden");
    expect(enqueue.mock.calls.length).toBe(before);

    const update = await tool(ro, "update_request", { id, images: [image] });
    expect(update.isError).toBe(true);
    expect(update.data.code).toBe("forbidden");
    const create = await tool(ro, "request_new_model", {
      title: "Nope",
      prompt: "p",
      images: [image],
    });
    expect(create.data.code).toBe("forbidden");
    await rw.close();
    await ro.close();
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

describe("MCP collection tools", () => {
  it("runs the collection tools for the owner", async () => {
    const { key, actor } = await setupUser();
    const a = await readyModel(actor, "Coll model A");
    const b = await readyModel(actor, "Coll model B");
    const client = await connect(key);

    const created = await tool(client, "create_collection", {
      name: "Agent list",
    });
    expect(created.isError).toBe(false);
    expect(created.data.visibility).toBe("private");
    const id = created.data.id as string;

    const added = await tool(client, "add_collection_models", {
      collection: id,
      models: [a.id, b.id],
    });
    expect(added.data.members).toHaveLength(2);
    const again = await tool(client, "add_collection_models", {
      collection: id,
      models: [a.id],
    });
    expect(again.data.members).toHaveLength(2);

    const updated = await tool(client, "update_collection", {
      collection: id,
      description: "Two cubes",
    });
    expect(updated.data.description).toBe("Two cubes");

    const removed = await tool(client, "remove_collection_models", {
      collection: id,
      models: [a.id],
    });
    expect(removed.data.members.map((m: { id: string }) => m.id)).toEqual([
      b.id,
    ]);

    const got = await tool(client, "get_collection", { collection: id });
    expect(got.data.owner.id).toBeTruthy();
    const listed = await tool(client, "list_my_collections", {});
    expect(listed.data.items.map((c: { id: string }) => c.id)).toContain(id);

    const deleted = await tool(client, "delete_collection", { collection: id });
    expect(deleted.data).toEqual({ deleted: true });
    expect(
      (await tool(client, "get_collection", { collection: id })).data.code,
    ).toBe("not_found");
  });

  it("hides a private collection from another user", async () => {
    const owner = await setupUser();
    const other = await setupUser();
    const created = await tool(await connect(owner.key), "create_collection", {
      name: "Mine",
    });
    const res = await tool(await connect(other.key), "get_collection", {
      collection: created.data.id,
    });
    expect(res.isError).toBe(true);
    expect(res.data.code).toBe("not_found");
  });

  it("denies the owner's read key and another user on collection writes", async () => {
    const { owner, key, actor } = await setupUser();
    const m = await readyModel(actor, "Guarded coll model");
    const owned = await tool(await connect(key), "create_collection", {
      name: "Guarded",
      visibility: "public",
    });
    const id = owned.data.id as string;
    const ownerRead = (await createTestApiKey(owner.id, "read")).key;
    const other = await setupUser();
    const writes: [string, Record<string, unknown>][] = [
      ["create_collection", { name: "x" }],
      ["update_collection", { collection: id, name: "x" }],
      ["delete_collection", { collection: id }],
      ["add_collection_models", { collection: id, models: [m.id] }],
      ["remove_collection_models", { collection: id, models: [m.id] }],
    ];
    const readClient = await connect(ownerRead);
    for (const [name, args] of writes) {
      const res = await tool(readClient, name, args);
      expect(res.isError, name).toBe(true);
      expect(res.data.code, name).toBe("forbidden");
    }
    const otherClient = await connect(other.key);
    for (const [name, args] of writes.slice(1)) {
      const res = await tool(otherClient, name, args);
      expect(res.isError, name).toBe(true);
      expect(res.data.code, name).toBe("forbidden");
    }
  });

  it("rejects update_collection with no field to change as invalid_input", async () => {
    const { key } = await setupUser();
    const client = await connect(key);
    const created = await tool(client, "create_collection", { name: "Edit" });
    const res = await tool(client, "update_collection", {
      collection: created.data.id,
    });
    expect(res.isError).toBe(true);
    expect(res.data.code).toBe("invalid_input");
  });
});

describe("MCP kit tools", () => {
  it("runs the kit tools for the owner", async () => {
    const { key, actor } = await setupUser();
    const a = await readyModel(actor, "Kit model A");
    const b = await readyModel(actor, "Kit model B");
    const client = await connect(key);

    const created = await tool(client, "create_kit", { title: "Agent kit" });
    expect(created.isError).toBe(false);
    const id = created.data.id as string;

    const added = await tool(client, "add_kit_models", {
      kit: id,
      models: [a.id, b.id],
    });
    expect(added.data.members.map((m: { id: string }) => m.id)).toEqual([
      a.id,
      b.id,
    ]);

    const updated = await tool(client, "update_kit", {
      kit: id,
      description: "Two cubes",
    });
    expect(updated.data.description).toBe("Two cubes");

    const bad = await tool(client, "reorder_kit_models", {
      kit: id,
      models: [a.id],
    });
    expect(bad.isError).toBe(true);
    expect(bad.data.code).toBe("invalid_input");
    const same = await tool(client, "get_kit", { kit: id });
    expect(same.data.members.map((m: { id: string }) => m.id)).toEqual([
      a.id,
      b.id,
    ]);

    const reordered = await tool(client, "reorder_kit_models", {
      kit: id,
      models: [b.id, a.id],
    });
    expect(reordered.data.members.map((m: { id: string }) => m.id)).toEqual([
      b.id,
      a.id,
    ]);

    const removed = await tool(client, "remove_kit_models", {
      kit: id,
      models: [a.id],
    });
    expect(removed.data.members).toHaveLength(1);

    const listed = await tool(client, "list_kits", { owner: "me" });
    expect(listed.data.items.map((k: { id: string }) => k.id)).toContain(id);

    const building = await tool(client, "download_kit", { kit: id });
    expect(building.isError).toBe(false);
    expect(building.data).toEqual({ status: "building" });

    const deleted = await tool(client, "delete_kit", { kit: id });
    expect(deleted.data).toEqual({ deleted: true });
    expect((await tool(client, "get_kit", { kit: id })).data.code).toBe(
      "not_found",
    );
  });

  it("denies the owner's read key and another user on kit writes", async () => {
    const { owner, key, actor } = await setupUser();
    const m = await readyModel(actor, "Guarded model");
    const owned = await tool(await connect(key), "create_kit", {
      title: "Guarded",
    });
    const id = owned.data.id as string;
    // The same owner holds a read key, so only the key permission can deny.
    const ownerRead = (await createTestApiKey(owner.id, "read")).key;
    const other = await setupUser();
    const writes: [string, Record<string, unknown>][] = [
      ["create_kit", { title: "x" }],
      ["update_kit", { kit: id, title: "x" }],
      ["delete_kit", { kit: id }],
      ["add_kit_models", { kit: id, models: [m.id] }],
      ["remove_kit_models", { kit: id, models: [m.id] }],
      ["reorder_kit_models", { kit: id, models: [m.id] }],
    ];
    const readClient = await connect(ownerRead);
    for (const [name, args] of writes) {
      const res = await tool(readClient, name, args);
      expect(res.isError, name).toBe(true);
      expect(res.data.code, name).toBe("forbidden");
    }
    const otherClient = await connect(other.key);
    for (const [name, args] of writes.slice(1)) {
      const res = await tool(otherClient, name, args);
      expect(res.isError, name).toBe(true);
      expect(res.data.code, name).toBe("forbidden");
    }
  });

  it("rejects update_kit with no field to change as invalid_input", async () => {
    const { key } = await setupUser();
    const client = await connect(key);
    const created = await tool(client, "create_kit", { title: "Empty edit" });
    const res = await tool(client, "update_kit", { kit: created.data.id });
    expect(res.isError).toBe(true);
    expect(res.data.code).toBe("invalid_input");
  });

  it("reorders an empty kit with an empty list and rejects it for a nonempty kit", async () => {
    const { key, actor } = await setupUser();
    const m = await readyModel(actor, "Reorder model");
    const client = await connect(key);
    const empty = await tool(client, "create_kit", { title: "Empty" });
    const ok = await tool(client, "reorder_kit_models", {
      kit: empty.data.id,
      models: [],
    });
    expect(ok.isError).toBe(false);
    expect(ok.data.members).toEqual([]);
    const full = await tool(client, "create_kit", {
      title: "Full",
      models: [m.id],
    });
    const bad = await tool(client, "reorder_kit_models", {
      kit: full.data.id,
      models: [],
    });
    expect(bad.isError).toBe(true);
    expect(bad.data.code).toBe("invalid_input");
    const after = await tool(client, "get_kit", { kit: full.data.id });
    expect(after.data.members.map((x: { id: string }) => x.id)).toEqual([m.id]);
    // The SDK rejects the empty list for add before the tool runs.
    const addEmpty = await client.callTool({
      name: "add_kit_models",
      arguments: { kit: full.data.id, models: [] },
    });
    expect(addEmpty.isError).toBe(true);
  });

  it("lets another user read a kit by visibility", async () => {
    const { key } = await setupUser();
    const other = await setupUser("read");
    const owner = await connect(key);
    const pub = await tool(owner, "create_kit", {
      title: "Public kit",
      visibility: "public",
    });
    const hidden = await tool(owner, "create_kit", {
      title: "Unlisted kit",
      visibility: "unlisted",
    });
    const reader = await connect(other.key);
    expect((await tool(reader, "get_kit", { kit: pub.data.id })).isError).toBe(
      false,
    );
    const dl = await tool(reader, "download_kit", { kit: pub.data.id });
    expect(dl.data).toEqual({ status: "building" });
    // An unlisted kit opens by link and stays out of lists of other users.
    expect(
      (await tool(reader, "get_kit", { kit: hidden.data.id })).isError,
    ).toBe(false);
    const listed = await tool(reader, "list_kits", {
      owner: pub.data.ownerId,
    });
    const ids = listed.data.items.map((k: { id: string }) => k.id);
    expect(ids).toContain(pub.data.id);
    expect(ids).not.toContain(hidden.data.id);
    const missing = await tool(reader, "get_kit", {
      kit: "00000000-0000-4000-8000-000000000000",
    });
    expect(missing.data.code).toBe("not_found");
  });
});

describe("search tools", () => {
  it("lets a read key search public kits and public collections only", async () => {
    const owner = await connect((await setupUser()).key);
    const reader = await connect((await setupUser("read")).key);
    const member = await tool(owner, "create_kit", {
      title: "Mcpsearch Kit",
      visibility: "public",
    });
    await tool(owner, "create_kit", {
      title: "Mcpsearch Hidden Kit",
      visibility: "unlisted",
    });
    const pub = await tool(owner, "create_collection", {
      name: "Mcpsearch Public",
      visibility: "public",
    });
    for (const visibility of ["unlisted", "private"]) {
      await tool(owner, "create_collection", {
        name: `Mcpsearch ${visibility}`,
        visibility,
      });
    }

    const kits = await tool(reader, "search_kits", { q: "mcpsearch" });
    expect(kits.isError).toBe(false);
    expect(kits.data.items.map((k: Json) => k.id)).toEqual([member.data.id]);
    expect(kits.data.items[0].highlights).toEqual([[0, 9]]);

    for (const client of [reader, owner]) {
      const collections = await tool(client, "search_collections", {
        q: "mcpsearch",
      });
      expect(collections.data.items.map((c: Json) => c.id)).toEqual([
        pub.data.id,
      ]);
    }
  });

  it("returns an empty page for an empty q and rejects 201 characters", async () => {
    const client = await connect((await setupUser("read")).key);
    for (const name of ["search_models", "search_kits", "search_collections"]) {
      for (const q of ["", "   "]) {
        const empty = await tool(client, name, { q });
        expect(empty.isError, `${name} q="${q}"`).toBe(false);
        expect(empty.data.items).toEqual([]);
      }
      const long = await client
        .callTool({ name, arguments: { q: "a".repeat(201) } })
        .catch((error: unknown) => error);
      expect(
        long instanceof Error || (long as { isError?: boolean }).isError,
        name,
      ).toBeTruthy();
      const max = await tool(client, name, { q: "a".repeat(200) });
      expect(max.isError, name).toBe(false);
    }
  });
});
