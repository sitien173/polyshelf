import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { model, modelFile } from "@/server/db/schema";
import type { Enqueue } from "@/server/queue/boss";
import { AppError } from "@/server/services/errors";
import { completeUpload, createUpload } from "@/server/services/files";
import {
  addKitModels,
  createKit,
  getKitDownload,
  removeKitModels,
} from "@/server/services/kits";
import { createModel, setModelHidden } from "@/server/services/models";
import type { Actor } from "@/server/services/types";
import { buildKitZip, removeKitZip } from "@/worker/jobs/build-kit-zip";
import { validateUpload } from "@/worker/jobs/validate-upload";
import { createTestUser } from "./helpers/auth";
import { setupTestDb } from "./helpers/db";
import { createTestStorage, putToUrl } from "./helpers/storage";

const ctx = setupTestDb();
const storage = createTestStorage();

// A stale hash queues a build. The default queue must not start in tests.
const idleEnqueue = vi.fn<Enqueue>(async () => {});
const download = (
  viewer: Actor | null,
  kitId: string,
  channel: "web" | "rest" = "web",
) =>
  getKitDownload(ctx.db, storage, viewer, kitId, channel, {
    enqueue: idleEnqueue,
  });

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/${name}`, import.meta.url));

function actorOf(userId: string, role: "user" | "admin" = "user"): Actor {
  return {
    userId,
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

async function setup() {
  const owner = await createTestUser(ctx.db, { name: "Olive Owner" });
  const viewer = await createTestUser(ctx.db);
  const admin = await createTestUser(ctx.db, { role: "admin" });
  const enqueue = vi.fn<Enqueue>(async () => {});
  return {
    enqueue,
    deps: { enqueue },
    job: { db: ctx.db, storage, enqueue },
    ownerActor: actorOf(owner.id),
    viewerActor: actorOf(viewer.id),
    adminActor: actorOf(admin.id, "admin"),
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** Uploads a fixture through the services and runs the validate job inline. */
async function readyModel(
  s: Setup,
  title: string,
  fixtureName: string,
  license?: "cc0" | "cc-by-4.0",
) {
  const created = await createModel(ctx.db, s.ownerActor, { title, license });
  const body = fixture(fixtureName);
  const up = await createUpload(ctx.db, storage, s.ownerActor, created.id, {
    kind: "glb",
    filename: fixtureName,
    sizeBytes: body.length,
    contentType: "model/gltf-binary",
  });
  expect((await putToUrl(up.uploadUrl, body, up.headers)).ok).toBe(true);
  await completeUpload(ctx.db, storage, s.ownerActor, created.id, up.uploadId, {
    enqueue: s.enqueue,
  });
  await validateUpload(
    { db: ctx.db, storage, enqueue: s.enqueue },
    { modelId: created.id, uploadId: up.uploadId, target: up.target },
  );
  return { ...created, body };
}

/** Adds a ready zip file with a real object, to show that every ready file goes into the kit ZIP. */
async function addExtraFile(modelId: string, body: Buffer) {
  const storageKey = `models/${modelId}/extra.zip`;
  await storage.put(storageKey, body, "application/zip");
  await ctx.db.insert(modelFile).values({
    modelId,
    kind: "zip",
    storageKey,
    sizeBytes: body.length,
    sha256: createHash("sha256").update(body).digest("hex"),
    status: "ready",
  });
}

async function kitRow(kitId: string) {
  const { rows } = await ctx.db.execute<{
    zip_status: string;
    zip_key: string | null;
    zip_hash: string | null;
    zip_size_bytes: string | null;
    zip_sha256: string | null;
  }>(
    `select zip_status, zip_key, zip_hash, zip_size_bytes, zip_sha256 from kit where id = '${kitId}'`,
  );
  return rows[0];
}

type ZipEntry = { name: string; data: Buffer };

/** Reads a store-mode ZIP from its central directory. The test ZIPs are small, so no ZIP64 is needed. */
function readZip(buf: Buffer): ZipEntry[] {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(eocd).toBeGreaterThanOrEqual(0);
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(p)).toBe(0x02014b50);
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString();
    expect(method).toBe(0);
    const localName = buf.readUInt16LE(offset + 26);
    const localExtra = buf.readUInt16LE(offset + 28);
    const start = offset + 30 + localName + localExtra;
    entries.push({ name, data: buf.subarray(start, start + size) });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function fetchZip(viewer: Actor, kitId: string) {
  const dl = await download(viewer, kitId, "web");
  if (dl.status !== "ready") throw new Error(`Download is ${dl.status}`);
  const res = await fetch(dl.url);
  expect(res.ok).toBe(true);
  const bytes = Buffer.from(await res.arrayBuffer());
  expect(bytes.length).toBe(dl.sizeBytes);
  expect(createHash("sha256").update(bytes).digest("hex")).toBe(dl.sha256);
  return readZip(bytes);
}

const names = (entries: ZipEntry[]) => entries.map((e) => e.name).sort();

describe("build-kit-zip", () => {
  it("builds a ZIP with every ready file of each visible member, LICENSES.txt, and manifest.json", async () => {
    const s = await setup();
    const cube = await readyModel(s, "Cube", "cube.glb", "cc0");
    const chair = await readyModel(s, "Chair", "chair.glb", "cc-by-4.0");
    await addExtraFile(chair.id, Buffer.from("extra zip bytes"));
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: "Furniture", models: [chair.id, cube.id] },
      s.deps,
    );

    expect(await download(s.viewerActor, kit.id, "web")).toEqual({
      status: "building",
    });
    await buildKitZip(s.job, { kitId: kit.id });

    const entries = await fetchZip(s.viewerActor, kit.id);
    expect(names(entries)).toEqual(
      [
        "Chair/Chair.glb",
        "Chair/Chair.zip",
        "Cube/Cube.glb",
        "LICENSES.txt",
        "manifest.json",
      ].sort(),
    );
    const data = (name: string) =>
      entries.find((e) => e.name === name)?.data as Buffer;
    expect(data("Cube/Cube.glb").equals(cube.body)).toBe(true);
    expect(data("Chair/Chair.glb").equals(chair.body)).toBe(true);
    expect(data("Chair/Chair.zip").toString()).toBe("extra zip bytes");

    const licenses = data("LICENSES.txt").toString();
    expect(licenses).toContain("Chair");
    expect(licenses).toContain("cc-by-4.0");
    expect(licenses).toContain("Cube");
    expect(licenses).toContain("cc0");

    const manifest = JSON.parse(data("manifest.json").toString());
    expect(manifest.kit.title).toBe("Furniture");
    expect(manifest.models.map((m: { title: string }) => m.title)).toEqual([
      "Chair",
      "Cube",
    ]);
    const chairFiles = manifest.models[0].files;
    expect(chairFiles.map((f: { path: string }) => f.path).sort()).toEqual([
      "Chair/Chair.glb",
      "Chair/Chair.zip",
    ]);
    expect(
      chairFiles.find((f: { kind: string }) => f.kind === "glb").sha256,
    ).toBe(createHash("sha256").update(chair.body).digest("hex"));

    const row = await kitRow(kit.id);
    expect(row.zip_status).toBe("ready");
    expect(row.zip_key).toMatch(
      new RegExp(
        `^kits/${kit.id}/[0-9a-f]{64}-[0-9a-f]{8}-[0-9a-f-]{27}\\.zip$`,
      ),
    );
  });

  it("gives members with the same title unique folders", async () => {
    const s = await setup();
    const a = await readyModel(s, "Same", "cube.glb");
    const b = await readyModel(s, "Same", "chair.glb");
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: "Twins", models: [a.id, b.id] },
      s.deps,
    );
    await buildKitZip(s.job, { kitId: kit.id });
    const entries = await fetchZip(s.viewerActor, kit.id);
    expect(names(entries).filter((n) => n.endsWith(".glb"))).toHaveLength(2);
    expect(new Set(names(entries)).size).toBe(entries.length);
  });

  it("serves building after a member is hidden and leaves the member out of the rebuilt ZIP", async () => {
    const s = await setup();
    const cube = await readyModel(s, "Cube", "cube.glb");
    const chair = await readyModel(s, "Chair", "chair.glb");
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: "Hide test", models: [cube.id, chair.id] },
      s.deps,
    );
    await buildKitZip(s.job, { kitId: kit.id });
    const before = await kitRow(kit.id);
    expect(names(await fetchZip(s.viewerActor, kit.id))).toContain(
      "Chair/Chair.glb",
    );

    s.enqueue.mockClear();
    await setModelHidden(ctx.db, s.adminActor, chair.id, true, s.deps);
    expect(s.enqueue).toHaveBeenCalledWith(
      "build-kit-zip",
      { kitId: kit.id },
      { singletonKey: kit.id, startAfter: 30 },
    );
    expect(await download(s.viewerActor, kit.id, "web")).toEqual({
      status: "building",
    });

    s.enqueue.mockClear();
    await buildKitZip(s.job, { kitId: kit.id });
    const after = await kitRow(kit.id);
    expect(after.zip_hash).not.toBe(before.zip_hash);
    expect(names(await fetchZip(s.viewerActor, kit.id))).toEqual(
      ["Cube/Cube.glb", "LICENSES.txt", "manifest.json"].sort(),
    );
    // The old ZIP stays for one hour, so a link that was handed out still works.
    expect(s.enqueue).toHaveBeenCalledWith(
      "remove-kit-zip",
      { key: before.zip_key },
      { startAfter: 3600 },
    );
    expect(await storage.head(before.zip_key as string)).not.toBeNull();
  });

  it("does nothing when the stored hash is current", async () => {
    const s = await setup();
    const cube = await readyModel(s, "Cube", "cube.glb");
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: "Stable", models: [cube.id] },
      s.deps,
    );
    await buildKitZip(s.job, { kitId: kit.id });
    const first = await kitRow(kit.id);
    s.enqueue.mockClear();
    const put = vi.spyOn(storage, "putStream");
    await buildKitZip(s.job, { kitId: kit.id });
    expect(put).not.toHaveBeenCalled();
    put.mockRestore();
    expect(await kitRow(kit.id)).toEqual(first);
    expect(s.enqueue).not.toHaveBeenCalled();
  });

  it("throws, stores no ZIP, and leaves the kit building when a file is missing in storage", async () => {
    const s = await setup();
    const cube = await readyModel(s, "Cube", "cube.glb");
    const lost = await createModel(ctx.db, s.ownerActor, { title: "Lost" });
    await ctx.db
      .update(model)
      .set({ status: "ready" })
      .where(eq(model.id, lost.id));
    await ctx.db.insert(modelFile).values({
      modelId: lost.id,
      kind: "glb",
      storageKey: `models/${lost.id}/missing.glb`,
      sizeBytes: 10,
      sha256: "e".repeat(64),
      status: "ready",
    });
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: "Broken", models: [cube.id, lost.id] },
      s.deps,
    );
    await expect(buildKitZip(s.job, { kitId: kit.id })).rejects.toThrow();
    const row = await kitRow(kit.id);
    expect(row.zip_status).toBe("building");
    expect(row.zip_key).toBeNull();
    expect(await download(s.viewerActor, kit.id, "web")).toEqual({
      status: "building",
    });
  });

  it("ends in failed with a reason for a kit of 51 members", async () => {
    const s = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 51; i++) {
      const m = await createModel(ctx.db, s.ownerActor, { title: `M${i}` });
      ids.push(m.id);
    }
    await ctx.db
      .update(model)
      .set({ status: "ready" })
      .where(eq(model.ownerId, s.ownerActor.userId));
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: "Too many", models: ids.slice(0, 50) },
      s.deps,
    );
    await addKitModels(ctx.db, s.ownerActor, kit.id, [ids[50]], s.deps);
    await buildKitZip(s.job, { kitId: kit.id });
    const dl = await download(s.viewerActor, kit.id, "web");
    expect(dl.status).toBe("failed");
    expect(dl.status === "failed" && dl.reason).toMatch(/50/);

    // A fix changes the hash, so the old failure no longer counts.
    await removeKitModels(ctx.db, s.ownerActor, kit.id, [ids[50]], s.deps);
    expect(await download(s.viewerActor, kit.id, "web")).toEqual({
      status: "building",
    });
  });

  it("ends in failed with a reason when the files are larger than MAX_KIT_ZIP_BYTES", async () => {
    const s = await setup();
    const a = await createModel(ctx.db, s.ownerActor, { title: "Big A" });
    const b = await createModel(ctx.db, s.ownerActor, { title: "Big B" });
    for (const m of [a, b]) {
      await ctx.db
        .update(model)
        .set({ status: "ready" })
        .where(eq(model.id, m.id));
      await ctx.db.insert(modelFile).values({
        modelId: m.id,
        kind: "glb",
        storageKey: `models/${m.id}/missing.glb`,
        sizeBytes: 1_610_612_736,
        sha256: "f".repeat(64),
        status: "ready",
      });
    }
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: "Too big", models: [a.id, b.id] },
      s.deps,
    );
    await buildKitZip(s.job, { kitId: kit.id });
    const dl = await download(s.viewerActor, kit.id, "web");
    expect(dl.status).toBe("failed");
    expect(dl.status === "failed" && dl.reason).toMatch(/2147483648/);
    expect((await kitRow(kit.id)).zip_key).toBeNull();
  });
});

describe("getKitDownload", () => {
  it("requires a signed-in viewer and hides a deleted or unknown kit", async () => {
    const s = await setup();
    expect(await code(download(null, "x", "web"))).toBe("unauthorized");
    expect(
      await code(
        download(s.viewerActor, "00000000-0000-4000-8000-000000000000", "web"),
      ),
    ).toBe("not_found");
  });

  it("records one download event with the channel for a ready ZIP and none while building", async () => {
    const s = await setup();
    const cube = await readyModel(s, "Cube", "cube.glb");
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: "Counted", models: [cube.id] },
      s.deps,
    );
    const events = async () =>
      (
        await ctx.db.execute<{ channel: string; user_id: string }>(
          `select channel, user_id from kit_download_event where kit_id = '${kit.id}'`,
        )
      ).rows;
    await download(s.viewerActor, kit.id, "rest");
    expect(await events()).toEqual([]);
    await buildKitZip(s.job, { kitId: kit.id });
    await download(s.viewerActor, kit.id, "rest");
    expect(await events()).toEqual([
      { channel: "rest", user_id: s.viewerActor.userId },
    ]);
  });
});

describe("remove-kit-zip", () => {
  it("removes an old key and keeps a key that a kit uses again", async () => {
    const s = await setup();
    const cube = await readyModel(s, "Cube", "cube.glb");
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: "Reuse", models: [cube.id] },
      s.deps,
    );
    await buildKitZip(s.job, { kitId: kit.id });
    const current = (await kitRow(kit.id)).zip_key as string;
    await removeKitZip({ db: ctx.db, storage }, { key: current });
    expect(await storage.head(current)).not.toBeNull();

    const old = `kits/${kit.id}/${"0".repeat(64)}.zip`;
    await storage.put(old, Buffer.from("old"), "application/zip");
    await removeKitZip({ db: ctx.db, storage }, { key: old });
    expect(await storage.head(old)).toBeNull();
  });
});

describe("stream storage", () => {
  it("uploads a multipart stream and reads it back as a stream with the same bytes", async () => {
    const chunk = Buffer.alloc(1024 * 1024, 7);
    const total = 20;
    const key = `kits/stream-test/${Date.now()}.bin`;
    const source = Readable.from(
      (function* () {
        for (let i = 0; i < total; i++) yield chunk;
      })(),
    );
    await storage.putStream(key, source, "application/octet-stream");
    const hash = createHash("sha256");
    let size = 0;
    for await (const part of await storage.getStream(key)) {
      hash.update(part);
      size += part.length;
    }
    const expected = createHash("sha256");
    for (let i = 0; i < total; i++) expected.update(chunk);
    expect(size).toBe(total * chunk.length);
    expect(hash.digest("hex")).toBe(expected.digest("hex"));
    await storage.remove(key);
  });

  it("rejects the upload when the source stream fails", async () => {
    const source = new Readable({
      read() {
        this.push(Buffer.alloc(1024));
        this.destroy(new Error("source failed"));
      },
    });
    await expect(
      storage.putStream(
        `kits/stream-test/fail-${Date.now()}.bin`,
        source,
        "x/y",
      ),
    ).rejects.toThrow();
  });
});

describe("kit ZIP fixes", () => {
  it("never lets an old removal job delete the ZIP of a later build with the same content", async () => {
    const s = await setup();
    const cube = await readyModel(s, "Cube", "cube.glb");
    const chair = await readyModel(s, "Chair", "chair.glb");
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: "ABA", models: [cube.id, chair.id] },
      s.deps,
    );
    await buildKitZip(s.job, { kitId: kit.id });
    const first = await kitRow(kit.id);
    await setModelHidden(ctx.db, s.adminActor, chair.id, true, s.deps);
    await buildKitZip(s.job, { kitId: kit.id });
    await setModelHidden(ctx.db, s.adminActor, chair.id, false, s.deps);
    await buildKitZip(s.job, { kitId: kit.id });
    const third = await kitRow(kit.id);
    expect(third.zip_hash).toBe(first.zip_hash);
    expect(third.zip_key).not.toBe(first.zip_key);

    // The first removal job runs late and finds the old key unused.
    await removeKitZip(
      { db: ctx.db, storage },
      { key: first.zip_key as string },
    );
    expect(await storage.head(first.zip_key as string)).toBeNull();
    expect(await storage.head(third.zip_key as string)).not.toBeNull();
    expect(names(await fetchZip(s.viewerActor, kit.id))).toContain(
      "Chair/Chair.glb",
    );
  });

  it("counts hidden members too for the 50-member limit and recovers when one leaves", async () => {
    const s = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 51; i++) {
      ids.push(
        (await createModel(ctx.db, s.ownerActor, { title: `H${i}` })).id,
      );
    }
    await ctx.db
      .update(model)
      .set({ status: "ready" })
      .where(eq(model.ownerId, s.ownerActor.userId));
    await ctx.db
      .update(model)
      .set({ status: "hidden" })
      .where(eq(model.id, ids[50]));
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: "Hidden count", models: ids },
      s.deps,
    );
    await buildKitZip(s.job, { kitId: kit.id });
    const failed = await download(s.viewerActor, kit.id);
    expect(failed.status).toBe("failed");
    expect(failed.status === "failed" && failed.reason).toMatch(/51/);

    // The over-limit state is part of the hash, so the failed ZIP is stale as soon as the member leaves.
    await removeKitModels(ctx.db, s.ownerActor, kit.id, [ids[50]], s.deps);
    expect((await download(s.viewerActor, kit.id)).status).toBe("building");
    await buildKitZip(s.job, { kitId: kit.id });
    expect((await kitRow(kit.id)).zip_status).toBe("ready");
    expect((await download(s.viewerActor, kit.id)).status).toBe("ready");
  });

  it("fails a cached ready kit when hidden members push it over the limit", async () => {
    const s = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 51; i++) {
      ids.push(
        (await createModel(ctx.db, s.ownerActor, { title: `C${i}` })).id,
      );
    }
    await ctx.db
      .update(model)
      .set({ status: "ready" })
      .where(eq(model.ownerId, s.ownerActor.userId));
    await ctx.db
      .update(model)
      .set({ status: "hidden" })
      .where(eq(model.id, ids[50]));
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: "Cached", models: ids.slice(0, 50) },
      s.deps,
    );
    await buildKitZip(s.job, { kitId: kit.id });
    expect((await kitRow(kit.id)).zip_status).toBe("ready");
    await addKitModels(ctx.db, s.ownerActor, kit.id, [ids[50]], s.deps);
    // The ready ZIP is stale at once, so no URL goes out until the build ends.
    expect((await download(s.viewerActor, kit.id)).status).toBe("building");
    await buildKitZip(s.job, { kitId: kit.id });
    expect((await kitRow(kit.id)).zip_status).toBe("failed");
    expect((await download(s.viewerActor, kit.id)).status).toBe("failed");
  });

  it("gives the same ZIP bytes for the same inputs at different times", async () => {
    const s = await setup();
    const cube = await readyModel(s, "Cube", "cube.glb");
    const make = (title: string) =>
      createKit(ctx.db, s.ownerActor, { title, models: [cube.id] }, s.deps);
    const a = await make("Same bytes");
    await buildKitZip(s.job, { kitId: a.id });
    // DOS time has a step of 2 seconds.
    await new Promise((resolve) => setTimeout(resolve, 2200));
    const b = await make("Same bytes");
    await buildKitZip(s.job, { kitId: b.id });
    const rowA = await kitRow(a.id);
    const rowB = await kitRow(b.id);
    expect(rowA.zip_sha256).toBeTruthy();
    expect(rowB.zip_sha256).toBe(rowA.zip_sha256);
  });

  it("queues a build when a download finds a stale hash and survives a failing queue", async () => {
    const s = await setup();
    const cube = await readyModel(s, "Cube", "cube.glb");
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: "Heal", models: [cube.id] },
      s.deps,
    );
    const enqueue = vi.fn<Enqueue>(async () => {});
    expect(
      await getKitDownload(ctx.db, storage, s.viewerActor, kit.id, "web", {
        enqueue,
      }),
    ).toEqual({ status: "building" });
    expect(enqueue).toHaveBeenCalledWith(
      "build-kit-zip",
      { kitId: kit.id },
      { singletonKey: kit.id, startAfter: 30 },
    );
    const broken = vi.fn<Enqueue>(async () => {
      throw new Error("queue down");
    });
    expect(
      await getKitDownload(ctx.db, storage, s.viewerActor, kit.id, "web", {
        enqueue: broken,
      }),
    ).toEqual({ status: "building" });
    expect(broken).toHaveBeenCalled();

    await buildKitZip(s.job, { kitId: kit.id });
    enqueue.mockClear();
    expect(
      (
        await getKitDownload(ctx.db, storage, s.viewerActor, kit.id, "web", {
          enqueue,
        })
      ).status,
    ).toBe("ready");
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("reads the kit row and the hash inputs in one repeatable read transaction", async () => {
    const s = await setup();
    const cube = await readyModel(s, "Cube", "cube.glb");
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: "Snapshot", models: [cube.id] },
      s.deps,
    );
    await buildKitZip(s.job, { kitId: kit.id });
    const spy = vi.spyOn(ctx.db, "transaction");
    expect((await download(s.viewerActor, kit.id)).status).toBe("ready");
    // One snapshot before signing and one after it.
    expect(spy).toHaveBeenCalledTimes(2);
    for (const call of spy.mock.calls) {
      expect(call[1]).toEqual({ isolationLevel: "repeatable read" });
    }
    spy.mockRestore();
  });

  it("discards a signed URL when the kit changes during signing and records no download", async () => {
    const s = await setup();
    const cube = await readyModel(s, "Cube", "cube.glb");
    const chair = await readyModel(s, "Chair", "chair.glb");
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: "Race", models: [cube.id, chair.id] },
      s.deps,
    );
    await buildKitZip(s.job, { kitId: kit.id });
    const racing = {
      ...storage,
      presignGet: async (...args: Parameters<typeof storage.presignGet>) => {
        // An edit commits between the first read and the end of signing.
        await setModelHidden(ctx.db, s.adminActor, chair.id, true, s.deps);
        return storage.presignGet(...args);
      },
    };
    const enqueue = vi.fn<Enqueue>(async () => {});
    expect(
      await getKitDownload(ctx.db, racing, s.viewerActor, kit.id, "web", {
        enqueue,
      }),
    ).toEqual({ status: "building" });
    expect(enqueue).toHaveBeenCalledWith(
      "build-kit-zip",
      { kitId: kit.id },
      { singletonKey: kit.id, startAfter: 30 },
    );
    const { rows } = await ctx.db.execute(
      `select 1 from kit_download_event where kit_id = '${kit.id}'`,
    );
    expect(rows).toHaveLength(0);
  });

  it("discards a signed URL when the ZIP key changes during signing", async () => {
    const s = await setup();
    const cube = await readyModel(s, "Cube", "cube.glb");
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: "Key race", models: [cube.id] },
      s.deps,
    );
    await buildKitZip(s.job, { kitId: kit.id });
    const racing = {
      ...storage,
      presignGet: async (...args: Parameters<typeof storage.presignGet>) => {
        await ctx.db.execute(
          `update kit set zip_key = 'kits/${kit.id}/other.zip' where id = '${kit.id}'`,
        );
        return storage.presignGet(...args);
      },
    };
    expect(
      await getKitDownload(ctx.db, racing, s.viewerActor, kit.id, "web", {
        enqueue: s.enqueue,
      }),
    ).toEqual({ status: "building" });
  });
});
