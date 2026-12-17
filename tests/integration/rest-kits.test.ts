import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as kitDownload from "@/app/api/v1/kits/[id]/download/route";
import * as kitModels from "@/app/api/v1/kits/[id]/models/route";
import * as oneKit from "@/app/api/v1/kits/[id]/route";
import * as kits from "@/app/api/v1/kits/route";
import * as openapi from "@/app/api/v1/openapi.json/route";
import { completeUpload, createUpload } from "@/server/services/files";
import { createModel } from "@/server/services/models";
import type { Actor } from "@/server/services/types";
import { buildKitZip } from "@/worker/jobs/build-kit-zip";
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

let ownerActor: Actor;
let ownerRw: string;
let ownerRead: string;
let otherRw: string;

beforeAll(async () => {
  const owner = await createTestUser(ctx.db);
  const other = await createTestUser(ctx.db);
  ownerActor = {
    userId: owner.id,
    role: "user",
    apiKeyId: null,
    permission: "read+write",
    channel: "web",
  };
  ownerRw = (await createTestApiKey(owner.id, "read+write")).key;
  ownerRead = (await createTestApiKey(owner.id, "read")).key;
  otherRw = (await createTestApiKey(other.id, "read+write")).key;
});

/** Uploads the cube through the services and runs the validate job inline. */
async function readyModel(title: string) {
  const created = await createModel(ctx.db, ownerActor, { title });
  const body = readFileSync(new URL("../fixtures/cube.glb", import.meta.url));
  const up = await createUpload(ctx.db, storage, ownerActor, created.id, {
    kind: "glb",
    filename: "cube.glb",
    sizeBytes: body.length,
    contentType: "model/gltf-binary",
  });
  expect((await putToUrl(up.uploadUrl, body, up.headers)).ok).toBe(true);
  await completeUpload(ctx.db, storage, ownerActor, created.id, up.uploadId, {
    enqueue,
  });
  await validateUpload(
    { db: ctx.db, storage, enqueue },
    { modelId: created.id, uploadId: up.uploadId, target: up.target },
  );
  return created;
}

async function newKit(models: string[] = [], title = "A kit") {
  const res = await call(
    kits.POST,
    "/api/v1/kits",
    {},
    { method: "POST", body: { title, models }, key: ownerRw },
  );
  expect(res.status).toBe(201);
  return res.body as { id: string; slug: string };
}

const members = (body: { members: { id: string }[] }) =>
  body.members.map((m) => m.id);

describe("kit routes", () => {
  it("creates, reads, edits, lists, and deletes a kit as the owner", async () => {
    const created = await newKit([], "Garden");
    const path = `/api/v1/kits/${created.id}`;
    const params = { id: created.id };

    const got = await call(oneKit.GET, path, params, { key: ownerRead });
    expect(got.status).toBe(200);
    expect(got.body.title).toBe("Garden");

    const edited = await call(oneKit.PATCH, path, params, {
      method: "PATCH",
      body: { description: "Plants" },
      key: ownerRw,
    });
    expect(edited.status).toBe(200);
    expect(edited.body.description).toBe("Plants");

    const listed = await call(
      kits.GET,
      "/api/v1/kits?owner=me",
      {},
      {
        key: ownerRead,
      },
    );
    expect(listed.status).toBe(200);
    expect(listed.body.items.map((k: { id: string }) => k.id)).toContain(
      created.id,
    );

    const deleted = await call(oneKit.DELETE, path, params, {
      method: "DELETE",
      key: ownerRw,
    });
    expect(deleted.status).toBe(204);
    const gone = await call(oneKit.GET, path, params, { key: ownerRead });
    expect(gone.status).toBe(404);
  });

  it("rejects a write without a key and with a read key", async () => {
    const created = await newKit();
    const params = { id: created.id };
    const body = { title: "Nope" };
    expect(
      (await call(kits.POST, "/x", {}, { method: "POST", body })).status,
    ).toBe(401);
    const denied = await call(
      kits.POST,
      "/x",
      {},
      {
        method: "POST",
        body,
        key: ownerRead,
      },
    );
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe("forbidden");
    for (const [handler, method] of [
      [oneKit.PATCH, "PATCH"],
      [oneKit.DELETE, "DELETE"],
    ] as const) {
      const res = await call(handler, "/x", params, {
        method,
        body: method === "PATCH" ? { title: "x" } : undefined,
        key: ownerRead,
      });
      expect(res.status, method).toBe(403);
    }
    for (const [handler, method] of [
      [kitModels.POST, "POST"],
      [kitModels.DELETE, "DELETE"],
      [kitModels.PUT, "PUT"],
    ] as const) {
      const res = await call(handler, "/x", params, {
        method,
        body: { models: ["a"] },
        key: ownerRead,
      });
      expect(res.status, method).toBe(403);
    }
  });

  it("returns forbidden to another user on every write", async () => {
    const created = await newKit();
    const params = { id: created.id };
    const patch = await call(oneKit.PATCH, "/x", params, {
      method: "PATCH",
      body: { title: "Taken" },
      key: otherRw,
    });
    expect(patch.status).toBe(403);
    expect(patch.body.error.code).toBe("forbidden");
    const del = await call(oneKit.DELETE, "/x", params, {
      method: "DELETE",
      key: otherRw,
    });
    expect(del.status).toBe(403);
    for (const [handler, method] of [
      [kitModels.POST, "POST"],
      [kitModels.DELETE, "DELETE"],
      [kitModels.PUT, "PUT"],
    ] as const) {
      const res = await call(handler, "/x", params, {
        method,
        body: { models: ["a"] },
        key: otherRw,
      });
      expect(res.status, method).toBe(403);
      expect(res.body.error.code, method).toBe("forbidden");
    }
  });

  it("adds, reorders, and removes members", async () => {
    const a = await readyModel("Model A");
    const b = await readyModel("Model B");
    const created = await newKit();
    const params = { id: created.id };
    const path = `/api/v1/kits/${created.id}/models`;
    const send = (
      handler: typeof kitModels.POST,
      method: string,
      ids: string[],
    ) =>
      call(handler, path, params, {
        method,
        body: { models: ids },
        key: ownerRw,
      });

    const added = await send(kitModels.POST, "POST", [a.id, b.id]);
    expect(added.status).toBe(200);
    expect(members(added.body)).toEqual([a.id, b.id]);

    const reordered = await send(kitModels.PUT, "PUT", [b.id, a.id]);
    expect(reordered.status).toBe(200);
    expect(members(reordered.body)).toEqual([b.id, a.id]);

    const bad = await send(kitModels.PUT, "PUT", [b.id]);
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("invalid_input");
    const after = await call(oneKit.GET, path, params, { key: ownerRead });
    expect(members(after.body)).toEqual([b.id, a.id]);

    const removed = await send(kitModels.DELETE, "DELETE", [b.id]);
    expect(removed.status).toBe(200);
    expect(members(removed.body)).toEqual([a.id]);
  });

  it("answers 202 with Retry-After while building, then 200 with the URL", async () => {
    const a = await readyModel("Zip model");
    const created = await newKit([a.id], "Zip kit");
    const params = { id: created.id };
    const path = `/api/v1/kits/${created.id}/download`;

    expect((await call(kitDownload.GET, path, params, {})).status).toBe(401);

    const building = await call(kitDownload.GET, path, params, {
      key: ownerRead,
    });
    expect(building.status).toBe(202);
    expect(building.headers.get("retry-after")).toBe("30");
    expect(building.body).toEqual({ status: "building" });

    await buildKitZip({ db: ctx.db, storage, enqueue }, { kitId: created.id });
    const ready = await call(kitDownload.GET, path, params, {
      key: ownerRead,
    });
    expect(ready.status).toBe(200);
    expect(ready.body.status).toBe("ready");
    expect(ready.body.url).toMatch(/^https?:\/\//);
    expect(ready.body.sizeBytes).toBeGreaterThan(0);
    expect(ready.body.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("reorders an empty kit with an empty list and rejects it for a nonempty kit", async () => {
    const a = await readyModel("Reorder A");
    const empty = await newKit();
    const ok = await call(
      kitModels.PUT,
      "/x",
      { id: empty.id },
      { method: "PUT", body: { models: [] }, key: ownerRw },
    );
    expect(ok.status).toBe(200);
    expect(ok.body.members).toEqual([]);
    const full = await newKit([a.id]);
    const bad = await call(
      kitModels.PUT,
      "/x",
      { id: full.id },
      { method: "PUT", body: { models: [] }, key: ownerRw },
    );
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("invalid_input");
    const after = await call(oneKit.GET, "/x", { id: full.id }, {});
    expect(members(after.body)).toEqual([a.id]);
    const addEmpty = await call(
      kitModels.POST,
      "/x",
      { id: full.id },
      { method: "POST", body: { models: [] }, key: ownerRw },
    );
    expect(addEmpty.status).toBe(400);
  });

  it("lets another user read a kit by visibility", async () => {
    const pub = await newKit([], "Open kit");
    const link = await call(
      kits.POST,
      "/x",
      {},
      {
        method: "POST",
        body: { title: "Link kit", visibility: "unlisted" },
        key: ownerRw,
      },
    );
    expect(link.status).toBe(201);
    expect(
      (await call(oneKit.GET, "/x", { id: pub.id }, { key: otherRw })).status,
    ).toBe(200);
    // An unlisted kit opens by link and stays out of lists of other users.
    expect(
      (await call(oneKit.GET, "/x", { id: link.body.id }, { key: otherRw }))
        .status,
    ).toBe(200);
    const listed = await call(
      kits.GET,
      `/api/v1/kits?owner=${link.body.ownerId}`,
      {},
      { key: otherRw },
    );
    const ids = listed.body.items.map((k: { id: string }) => k.id);
    expect(ids).toContain(pub.id);
    expect(ids).not.toContain(link.body.id);
    const dl = await call(
      kitDownload.GET,
      "/x",
      { id: pub.id },
      { key: otherRw },
    );
    expect(dl.status).toBe(202);
    const missing = await call(
      oneKit.GET,
      "/x",
      { id: "00000000-0000-4000-8000-000000000000" },
      { key: otherRw },
    );
    expect(missing.status).toBe(404);
  });

  it("declares the 202 and 409 download answers in OpenAPI", async () => {
    const { body } = await call(openapi.GET, "/api/v1/openapi.json", {});
    const { responses } = body.paths["/kits/{id}/download"].get;
    expect(responses["200"]).toBeDefined();
    expect(responses["202"].headers["Retry-After"]).toBeDefined();
    expect(
      responses["202"].content["application/json"].schema.properties.status
        .const,
    ).toBe("building");
    const failed =
      responses["409"].content["application/json"].schema.properties;
    expect(failed.status.const).toBe("failed");
    expect(failed.reason).toBeDefined();
  });
});
