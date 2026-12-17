import { readFileSync } from "node:fs";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import * as mcpRoute from "@/app/api/mcp/route";
import * as meModelsRoute from "@/app/api/v1/me/models/route";
import * as fileRoute from "@/app/api/v1/models/[id]/files/[fileId]/route";
import * as mediaRoute from "@/app/api/v1/models/[id]/media/[mediaId]/route";
import * as thumbnailRoute from "@/app/api/v1/models/[id]/thumbnail/route";
import { buildOpenApi } from "@/server/api/openapi";
import { model, modelFile, modelMedia } from "@/server/db/schema";
import {
  completeUpload,
  createUpload,
  deleteFile,
  deleteMedia,
} from "@/server/services/files";
import { createModel, setThumbnail } from "@/server/services/models";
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

// A parsed tool result has no fixed shape.
// biome-ignore lint/suspicious/noExplicitAny: test helper
type Json = any;

const cube = () =>
  readFileSync(new URL("../fixtures/cube.glb", import.meta.url));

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
  const [file] = await ctx.db
    .select()
    .from(modelFile)
    .where(eq(modelFile.id, up.uploadId));
  return { model: created, file };
}

/** Adds a ready media row with a real object in storage. */
async function readyMedia(modelId: string, name: string) {
  const [row] = await ctx.db
    .insert(modelMedia)
    .values({
      modelId,
      role: "gallery",
      storageKey: `media/${modelId}/${name}.png`,
      status: "ready",
    })
    .returning();
  await storage.put(row.storageKey, Buffer.from("png"), "image/png");
  return row;
}

const idParams = (id: string) => ({ id });

describe("list_my_models", () => {
  it("returns only the failed models of the caller, paged, over MCP and REST", async () => {
    const me = await setupUser();
    const other = await setupUser();
    const ids: string[] = [];
    for (const title of ["F1", "F2", "F3"]) {
      const m = await createModel(ctx.db, me.actor, { title });
      ids.push(m.id);
    }
    await createModel(ctx.db, me.actor, { title: "Draft" });
    const foreign = await createModel(ctx.db, other.actor, {
      title: "Foreign",
    });
    await ctx.db
      .update(model)
      .set({ status: "failed" })
      .where(eq(model.id, foreign.id));
    for (const id of ids) {
      await ctx.db
        .update(model)
        .set({ status: "failed" })
        .where(eq(model.id, id));
    }

    const client = await connect(me.key);
    const first = await tool(client, "list_my_models", {
      status: "failed",
      limit: 2,
    });
    expect(first.isError).toBe(false);
    expect(first.data.items).toHaveLength(2);
    expect(first.data.nextCursor).toEqual(expect.any(String));
    const second = await tool(client, "list_my_models", {
      status: "failed",
      limit: 2,
      cursor: first.data.nextCursor,
    });
    expect(second.data.items).toHaveLength(1);
    expect(second.data.nextCursor).toBeNull();
    const got = [...first.data.items, ...second.data.items].map(
      (m: Json) => m.id,
    );
    expect(got.sort()).toEqual([...ids].sort());
    await client.close();

    const rest = await call(
      meModelsRoute.GET,
      "/api/v1/me/models?status=failed&limit=2",
      {},
      { key: me.key },
    );
    expect(rest.status).toBe(200);
    expect(rest.body.items).toHaveLength(2);
    const bad = await call(
      meModelsRoute.GET,
      "/api/v1/me/models?status=nope",
      {},
      { key: me.key },
    );
    expect(bad.status).toBe(400);
  });

  it("lets a read key list its models and refuses anonymous callers", async () => {
    const reader = await setupUser("read");
    const ok = await call(
      meModelsRoute.GET,
      "/api/v1/me/models",
      {},
      {
        key: reader.key,
      },
    );
    expect(ok.status).toBe(200);
    const anon = await call(meModelsRoute.GET, "/api/v1/me/models", {});
    expect(anon.status).toBe(401);
  });
});

describe("get_upload_status", () => {
  it("reports a file upload to the owner over MCP and REST", async () => {
    const me = await setupUser();
    const { model: m, file } = await readyModel(me.actor, "Status Cube");
    const client = await connect(me.key);
    const res = await tool(client, "get_upload_status", {
      model: m.id,
      uploadId: file.id,
    });
    expect(res.isError).toBe(false);
    expect(res.data).toMatchObject({ status: "ready", kind: "glb" });
    await client.close();

    const rest = await call(
      fileRoute.GET,
      `/api/v1/models/${m.id}/files/${file.id}`,
      { id: m.id, fileId: file.id },
      { key: me.key },
    );
    expect(rest.status).toBe(200);
    expect(rest.body.status).toBe("ready");
  });

  it("hides the upload of another owner", async () => {
    const me = await setupUser();
    const other = await setupUser();
    const { model: m, file } = await readyModel(me.actor, "Private Status");
    const client = await connect(other.key);
    const res = await tool(client, "get_upload_status", {
      model: m.id,
      uploadId: file.id,
    });
    expect(res.isError).toBe(true);
    expect(res.data.code).toBe("forbidden");
    await client.close();
  });
});

describe("get_upload_status with a read key", () => {
  it("gives the owner the status, and keeps another user out", async () => {
    const owner = await setupUser("read");
    const other = await setupUser("read");
    const { model: m, file } = await readyModel(owner.actor, "Read Status");

    const client = await connect(owner.key);
    const res = await tool(client, "get_upload_status", {
      model: m.id,
      uploadId: file.id,
    });
    expect(res.isError).toBe(false);
    expect(res.data).toMatchObject({ status: "ready", kind: "glb" });
    await client.close();

    const rest = await call(
      fileRoute.GET,
      `/api/v1/models/${m.id}/files/${file.id}`,
      { id: m.id, fileId: file.id },
      { key: owner.key },
    );
    expect(rest.status).toBe(200);
    expect(rest.body.status).toBe("ready");

    const otherClient = await connect(other.key);
    const denied = await tool(otherClient, "get_upload_status", {
      model: m.id,
      uploadId: file.id,
    });
    expect(denied.data.code).toBe("forbidden");
    await otherClient.close();
    const deniedRest = await call(
      fileRoute.GET,
      "/x",
      { id: m.id, fileId: file.id },
      { key: other.key },
    );
    expect(deniedRest.status).toBe(403);
  });
});

describe("delete_file", () => {
  it("sets the model to draft and removes the object when the last ready GLB goes", async () => {
    const me = await setupUser();
    const { model: m, file } = await readyModel(me.actor, "Delete Glb");
    const [before] = await ctx.db
      .select()
      .from(model)
      .where(eq(model.id, m.id));
    expect(before.status).toBe("ready");
    expect(await storage.head(file.storageKey)).not.toBeNull();

    const client = await connect(me.key);
    const res = await tool(client, "delete_file", {
      model: m.id,
      fileId: file.id,
    });
    expect(res.isError).toBe(false);
    expect(res.data).toEqual({ deleted: true });
    await client.close();

    const [after] = await ctx.db.select().from(model).where(eq(model.id, m.id));
    expect(after.status).toBe("draft");
    expect(
      await ctx.db.select().from(modelFile).where(eq(modelFile.id, file.id)),
    ).toHaveLength(0);
    expect(await storage.head(file.storageKey)).toBeNull();
  });

  it("deletes over REST and reports not_found for a file of another model", async () => {
    const me = await setupUser();
    const a = await readyModel(me.actor, "File A");
    const b = await readyModel(me.actor, "File B");
    const wrong = await call(
      fileRoute.DELETE,
      `/api/v1/models/${a.model.id}/files/${b.file.id}`,
      { id: a.model.id, fileId: b.file.id },
      { method: "DELETE", key: me.key },
    );
    expect(wrong.status).toBe(404);
    const ok = await call(
      fileRoute.DELETE,
      `/api/v1/models/${a.model.id}/files/${a.file.id}`,
      { id: a.model.id, fileId: a.file.id },
      { method: "DELETE", key: me.key },
    );
    expect(ok.status).toBe(204);
  });

  it("does not change the model of another owner", async () => {
    const me = await setupUser();
    const other = await setupUser();
    const { model: m, file } = await readyModel(me.actor, "Foreign File");
    const res = await call(
      fileRoute.DELETE,
      `/api/v1/models/${m.id}/files/${file.id}`,
      { id: m.id, fileId: file.id },
      { method: "DELETE", key: other.key },
    );
    expect(res.status).toBe(403);
    expect(await storage.head(file.storageKey)).not.toBeNull();
  });
});

describe("completeUpload against deleteFile", () => {
  it("keeps the model status and enqueues nothing when the upload row is gone", async () => {
    const me = await setupUser();
    const created = await createModel(ctx.db, me.actor, {
      title: "Complete Race",
    });
    const body = cube();
    const up = await createUpload(ctx.db, storage, me.actor, created.id, {
      kind: "glb",
      filename: "cube.glb",
      sizeBytes: body.length,
      contentType: "model/gltf-binary",
    });
    expect((await putToUrl(up.uploadUrl, body, up.headers)).ok).toBe(true);
    // The head call comes after the first read of the upload row.
    const racing = {
      ...storage,
      head: async (key: string) => {
        const head = await storage.head(key);
        await deleteFile(ctx.db, storage, me.actor, created.id, up.uploadId);
        return head;
      },
    };
    const queued = vi.fn(async (_name: string, _payload: unknown) => undefined);
    await expect(
      completeUpload(ctx.db, racing, me.actor, created.id, up.uploadId, {
        enqueue: queued,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    const [row] = await ctx.db
      .select()
      .from(model)
      .where(eq(model.id, created.id));
    expect(row.status).toBe("draft");
    expect(queued).not.toHaveBeenCalled();
  });
});

describe("deleteFile status recompute", () => {
  const statusOf = async (id: string) =>
    (await ctx.db.select().from(model).where(eq(model.id, id)))[0].status;

  it("sets a ready model to draft when its last ready GLB goes", async () => {
    const me = await setupUser();
    const { model: m, file } = await readyModel(me.actor, "Recompute Ready");
    await deleteFile(ctx.db, storage, me.actor, m.id, file.id);
    expect(await statusOf(m.id)).toBe("draft");
  });

  it("sets a processing model to draft when its only pending GLB goes", async () => {
    const me = await setupUser();
    const created = await createModel(ctx.db, me.actor, { title: "Pending" });
    const up = await createUpload(ctx.db, storage, me.actor, created.id, {
      kind: "glb",
      filename: "cube.glb",
      sizeBytes: 10,
      contentType: "model/gltf-binary",
    });
    await ctx.db
      .update(model)
      .set({ status: "processing" })
      .where(eq(model.id, created.id));
    await deleteFile(ctx.db, storage, me.actor, created.id, up.uploadId);
    expect(await statusOf(created.id)).toBe("draft");
  });

  it("keeps a hidden model hidden", async () => {
    const me = await setupUser();
    const { model: m, file } = await readyModel(me.actor, "Recompute Hidden");
    await ctx.db
      .update(model)
      .set({ status: "hidden" })
      .where(eq(model.id, m.id));
    await deleteFile(ctx.db, storage, me.actor, m.id, file.id);
    expect(await statusOf(m.id)).toBe("hidden");
  });

  it("keeps a ready model ready when another ready GLB would remain", async () => {
    const me = await setupUser();
    const { model: m } = await readyModel(me.actor, "Recompute Zip");
    const [zip] = await ctx.db
      .insert(modelFile)
      .values({
        modelId: m.id,
        kind: "zip",
        storageKey: `models/${m.id}/extra.zip`,
        status: "ready",
      })
      .returning();
    await deleteFile(ctx.db, storage, me.actor, m.id, zip.id);
    expect(await statusOf(m.id)).toBe("ready");
  });
});

describe("setThumbnail against deleteMedia", () => {
  it("fails with not_found for a removed media id and keeps the old thumbnail", async () => {
    const me = await setupUser();
    const { model: m } = await readyModel(me.actor, "Thumb Race");
    const keep = await readyMedia(m.id, "keep");
    const gone = await readyMedia(m.id, "gone");
    await setThumbnail(ctx.db, me.actor, m.id, keep.id);
    await deleteMedia(ctx.db, storage, me.actor, m.id, gone.id);
    await expect(
      setThumbnail(ctx.db, me.actor, m.id, gone.id),
    ).rejects.toMatchObject({ code: "not_found" });
    const [row] = await ctx.db.select().from(model).where(eq(model.id, m.id));
    expect(row.thumbnailMediaId).toBe(keep.id);
  });

  it("never leaves a thumbnail that points to a removed row", async () => {
    const me = await setupUser();
    const { model: m } = await readyModel(me.actor, "Thumb Stress");
    for (let i = 0; i < 8; i++) {
      const media = await readyMedia(m.id, `s${i}`);
      await Promise.allSettled([
        setThumbnail(ctx.db, me.actor, m.id, media.id),
        deleteMedia(ctx.db, storage, me.actor, m.id, media.id),
      ]);
      const [row] = await ctx.db.select().from(model).where(eq(model.id, m.id));
      if (row.thumbnailMediaId) {
        const live = await ctx.db
          .select()
          .from(modelMedia)
          .where(eq(modelMedia.id, row.thumbnailMediaId));
        expect(live, `round ${i}`).toHaveLength(1);
      }
    }
  });
});

describe("delete_media and set_thumbnail", () => {
  it("deletes a media row, clears the thumbnail, and removes the object", async () => {
    const me = await setupUser();
    const { model: m } = await readyModel(me.actor, "Media Model");
    const media = await readyMedia(m.id, "one");
    const client = await connect(me.key);
    const set = await tool(client, "set_thumbnail", {
      model: m.id,
      mediaId: media.id,
    });
    expect(set.isError).toBe(false);
    const [withThumb] = await ctx.db
      .select()
      .from(model)
      .where(eq(model.id, m.id));
    expect(withThumb.thumbnailMediaId).toBe(media.id);

    const del = await tool(client, "delete_media", {
      model: m.id,
      mediaId: media.id,
    });
    expect(del.data).toEqual({ deleted: true });
    await client.close();
    const [after] = await ctx.db.select().from(model).where(eq(model.id, m.id));
    expect(after.thumbnailMediaId).toBeNull();
    expect(await storage.head(media.storageKey)).toBeNull();
  });

  it("fails set_thumbnail with not_found for media of another model or a pending row", async () => {
    const me = await setupUser();
    const a = await readyModel(me.actor, "Thumb A");
    const b = await readyModel(me.actor, "Thumb B");
    const foreignMedia = await readyMedia(b.model.id, "b");
    const [pending] = await ctx.db
      .insert(modelMedia)
      .values({
        modelId: a.model.id,
        role: "gallery",
        storageKey: `staging/${a.model.id}/p/p.png`,
        status: "pending",
      })
      .returning();
    const client = await connect(me.key);
    for (const mediaId of [foreignMedia.id, pending.id, "not-a-uuid"]) {
      const res = await tool(client, "set_thumbnail", {
        model: a.model.id,
        mediaId,
      });
      expect(res.isError).toBe(true);
      expect(res.data.code).toBe("not_found");
    }
    await client.close();
  });

  it("works over REST", async () => {
    const me = await setupUser();
    const { model: m } = await readyModel(me.actor, "Rest Media");
    const media = await readyMedia(m.id, "rest");
    const put = await call(
      thumbnailRoute.PUT,
      `/api/v1/models/${m.id}/thumbnail`,
      idParams(m.id),
      { method: "PUT", key: me.key, body: { mediaId: media.id } },
    );
    expect(put.status).toBe(200);
    const del = await call(
      mediaRoute.DELETE,
      `/api/v1/models/${m.id}/media/${media.id}`,
      { id: m.id, mediaId: media.id },
      { method: "DELETE", key: me.key },
    );
    expect(del.status).toBe(204);
  });
});

describe("read keys", () => {
  it("get forbidden from each write tool and route", async () => {
    const me = await setupUser();
    const reader = await setupUser("read");
    const { model: m, file } = await readyModel(me.actor, "Read Denied");
    const media = await readyMedia(m.id, "denied");
    const client = await connect(reader.key);
    const calls: [string, Record<string, unknown>][] = [
      ["delete_file", { model: m.id, fileId: file.id }],
      ["delete_media", { model: m.id, mediaId: media.id }],
      ["set_thumbnail", { model: m.id, mediaId: media.id }],
    ];
    for (const [name, args] of calls) {
      const res = await tool(client, name, args);
      expect(res.isError, name).toBe(true);
      expect(res.data.code, name).toBe("forbidden");
    }
    await client.close();

    const rest = [
      call(
        fileRoute.DELETE,
        "/x",
        { id: m.id, fileId: file.id },
        { method: "DELETE", key: reader.key },
      ),
      call(
        mediaRoute.DELETE,
        "/x",
        { id: m.id, mediaId: media.id },
        { method: "DELETE", key: reader.key },
      ),
      call(thumbnailRoute.PUT, "/x", idParams(m.id), {
        method: "PUT",
        key: reader.key,
        body: { mediaId: media.id },
      }),
    ];
    for (const res of await Promise.all(rest)) {
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("forbidden");
    }
    expect(await storage.head(file.storageKey)).not.toBeNull();
  });
});

describe("OpenAPI", () => {
  it("lists the owner routes", () => {
    const paths = (buildOpenApi() as { paths: Record<string, object> }).paths;
    expect(Object.keys(paths)).toEqual(
      expect.arrayContaining([
        "/me/models",
        "/models/{id}/files/{fileId}",
        "/models/{id}/media/{mediaId}",
        "/models/{id}/thumbnail",
      ]),
    );
  });
});
