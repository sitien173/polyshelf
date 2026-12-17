import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "@/server/db/client";
import { model, modelFile, modelMedia } from "@/server/db/schema";
import type { Enqueue } from "@/server/queue/boss";
import { getBoss, enqueue as realEnqueue } from "@/server/queue/boss";
import { AppError } from "@/server/services/errors";
import {
  completeUpload,
  createUpload,
  deleteFile,
  promoteValidatedFile,
} from "@/server/services/files";
import { createKit } from "@/server/services/kits";
import { createModel } from "@/server/services/models";
import type { Actor } from "@/server/services/types";
import { ObjectTooLargeError } from "@/server/storage/s3";
import { startWorker } from "@/worker/index";
import { cleanupStaging, purgeDeleted } from "@/worker/jobs/cleanup";
import { validateUpload } from "@/worker/jobs/validate-upload";
import { createTestUser } from "./helpers/auth";
import { setupTestDb } from "./helpers/db";
import { createTestStorage, putToUrl } from "./helpers/storage";

const ctx = setupTestDb();
const storage = createTestStorage();

beforeAll(() => {
  // getEnv caches on first use, so the test database must be set before any service call.
  process.env.DATABASE_URL = ctx.url;
});

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/${name}`, import.meta.url));

const noQueue = () => vi.fn<Enqueue>(async () => {});

async function setup() {
  const owner = await createTestUser(ctx.db);
  const actor: Actor = {
    userId: owner.id,
    role: "user",
    apiKeyId: null,
    permission: "read+write",
    channel: "web",
  };
  const created = await createModel(ctx.db, actor, { title: "Worker test" });
  return { actor, modelId: created.id };
}

type Kind = "glb" | "zip" | "stl" | "image";
const CONTENT_TYPE: Record<Kind, string> = {
  glb: "model/gltf-binary",
  zip: "application/zip",
  stl: "model/stl",
  image: "image/png",
};

/** Runs createUpload, the PUT, and completeUpload. Returns the job payload. */
async function upload(
  actor: Actor,
  modelId: string,
  kind: Kind,
  filename: string,
  body: Buffer,
  enqueue: Enqueue = noQueue(),
) {
  const up = await createUpload(ctx.db, storage, actor, modelId, {
    kind,
    filename,
    sizeBytes: body.length,
    contentType: CONTENT_TYPE[kind],
  });
  const put = await putToUrl(up.uploadUrl, body, up.headers);
  expect(put.ok).toBe(true);
  await completeUpload(ctx.db, storage, actor, modelId, up.uploadId, {
    enqueue,
  });
  return {
    up,
    payload: { modelId, uploadId: up.uploadId, target: up.target },
  };
}

const deps = (enqueue: Enqueue = noQueue()) => ({
  db: ctx.db,
  storage,
  enqueue,
});

const getModel = async (id: string) =>
  (await ctx.db.select().from(model).where(eq(model.id, id)))[0];
const getFile = async (id: string) =>
  (await ctx.db.select().from(modelFile).where(eq(modelFile.id, id)))[0];

function readmeTriangles(file: string): number {
  const readme = readFileSync(
    new URL("../fixtures/README.md", import.meta.url),
    "utf8",
  );
  const row = readme.split("\n").find((l) => l.startsWith(`| \`${file}\``));
  const count = row?.split("|")[3]?.trim();
  return Number(count);
}

async function until<T>(
  read: () => Promise<T | undefined>,
  ms = 90_000,
): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > end) throw new Error("Timed out");
    await new Promise((r) => setTimeout(r, 500));
  }
}

describe("worker end to end", () => {
  let worker: { stop: () => Promise<void> };
  afterAll(async () => {
    await worker?.stop();
    await (await getBoss()).stop({ graceful: false });
    await (
      getDb() as unknown as { $client: { end(): Promise<void> } }
    ).$client.end();
  });

  it("turns an uploaded cube into a ready model with stats and a thumbnail", async () => {
    const { actor, modelId } = await setup();
    await upload(
      actor,
      modelId,
      "glb",
      "cube.glb",
      fixture("cube.glb"),
      realEnqueue,
    );
    worker = await startWorker();
    const media = await until(async () => {
      const [row] = await ctx.db
        .select()
        .from(modelMedia)
        .where(
          and(
            eq(modelMedia.modelId, modelId),
            eq(modelMedia.role, "thumbnail"),
            eq(modelMedia.status, "ready"),
          ),
        );
      return row;
    });
    const row = await getModel(modelId);
    expect(row.status).toBe("ready");
    expect(row.thumbnailMediaId).toBe(media.id);
    expect(readmeTriangles("cube.glb")).toBe(12);
    expect((row.stats as { triangles: number }).triangles).toBe(
      readmeTriangles("cube.glb"),
    );
  });
});

describe("validate-upload for GLB files", () => {
  it("keeps a model hidden that an admin hid between promotion and publication", async () => {
    const { actor, modelId } = await setup();
    const { payload } = await upload(
      actor,
      modelId,
      "glb",
      "chair.glb",
      fixture("chair.glb"),
    );
    const stagingKey = (await getFile(payload.uploadId)).storageKey;
    let promoted = false;
    let hidden = false;
    const racing = {
      ...storage,
      remove: async (key: string) => {
        if (key === stagingKey) promoted = true;
        await storage.remove(key);
      },
    };
    // The publish transaction opens after the worker read the model status.
    // The hide runs just before it, so the status read is stale.
    const racingDb = new Proxy(ctx.db, {
      get(target, prop) {
        const value = Reflect.get(target, prop, target);
        if (prop !== "transaction") {
          return typeof value === "function" ? value.bind(target) : value;
        }
        return async (...args: unknown[]) => {
          if (promoted && !hidden) {
            hidden = true;
            await ctx.db
              .update(model)
              .set({ status: "hidden" })
              .where(eq(model.id, modelId));
          }
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    });
    await validateUpload(
      { db: racingDb, storage: racing, enqueue: noQueue() },
      payload,
    );
    expect(hidden).toBe(true);
    expect((await getModel(modelId)).status).toBe("hidden");
  });

  it("does not publish ready when the GLB is deleted after promotion", async () => {
    const { actor, modelId } = await setup();
    const { payload } = await upload(
      actor,
      modelId,
      "glb",
      "chair.glb",
      fixture("chair.glb"),
    );
    const stagingKey = (await getFile(payload.uploadId)).storageKey;
    // The worker removes the staging object right after promotion. The delete runs there.
    const racing = {
      ...storage,
      remove: async (key: string) => {
        if (key === stagingKey) {
          await deleteFile(ctx.db, storage, actor, modelId, payload.uploadId);
        }
        await storage.remove(key);
      },
    };
    const enqueue = noQueue();
    await validateUpload({ db: ctx.db, storage: racing, enqueue }, payload);
    expect((await getModel(modelId)).status).toBe("draft");
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("promotes a valid GLB, stores hash and stats, and queues the next jobs", async () => {
    const { actor, modelId } = await setup();
    const body = fixture("chair.glb");
    const { payload } = await upload(actor, modelId, "glb", "chair.glb", body);
    const enqueue = noQueue();
    await validateUpload(deps(enqueue), payload);

    const file = await getFile(payload.uploadId);
    expect(file.status).toBe("ready");
    expect(file.storageKey).toBe(`models/${modelId}/${file.id}.glb`);
    expect(file.sha256).toBe(createHash("sha256").update(body).digest("hex"));
    expect(file.sizeBytes).toBe(body.length);
    expect(file.validationReport).toMatchObject({ reasons: [] });
    expect(await storage.head(file.storageKey)).toEqual({ size: body.length });

    const row = await getModel(modelId);
    expect(row.status).toBe("ready");
    expect((row.stats as { triangles: number }).triangles).toBe(86);
    expect(enqueue).toHaveBeenCalledWith(
      "render-thumbnail",
      { modelId },
      expect.anything(),
    );
    expect(enqueue).toHaveBeenCalledWith(
      "embed-model",
      { modelId },
      { singletonKey: modelId },
    );
  });

  it("rejects an invalid GLB and marks the model failed", async () => {
    const { actor, modelId } = await setup();
    const { payload, up } = await upload(
      actor,
      modelId,
      "glb",
      "bad.glb",
      fixture("external-uri.glb"),
    );
    const enqueue = noQueue();
    await validateUpload(deps(enqueue), payload);
    const file = await getFile(payload.uploadId);
    expect(file.status).toBe("rejected");
    expect(
      (file.validationReport as { reasons: string[] }).reasons.join(" "),
    ).toMatch(/external uri/i);
    expect((await getModel(modelId)).status).toBe("failed");
    expect(enqueue).not.toHaveBeenCalled();
    expect(up.uploadId).toBe(payload.uploadId);
  });

  it("keeps the model ready when a replacement GLB is invalid", async () => {
    const { actor, modelId } = await setup();
    const first = await upload(
      actor,
      modelId,
      "glb",
      "cube.glb",
      fixture("cube.glb"),
    );
    await validateUpload(deps(), first.payload);
    expect((await getModel(modelId)).status).toBe("ready");

    const second = await upload(
      actor,
      modelId,
      "glb",
      "bad.glb",
      fixture("not-a-glb.glb"),
    );
    expect((await getModel(modelId)).status).toBe("ready");
    await validateUpload(deps(), second.payload);
    expect((await getFile(second.payload.uploadId)).status).toBe("rejected");
    expect((await getFile(first.payload.uploadId)).status).toBe("ready");
    expect((await getModel(modelId)).status).toBe("ready");
  });

  it("replaces the ready GLB with a valid one", async () => {
    const { actor, modelId } = await setup();
    const first = await upload(
      actor,
      modelId,
      "glb",
      "cube.glb",
      fixture("cube.glb"),
    );
    await validateUpload(deps(), first.payload);
    const oldKey = (await getFile(first.payload.uploadId)).storageKey;
    const body = fixture("chair.glb");
    const second = await upload(actor, modelId, "glb", "chair.glb", body);
    await validateUpload(deps(), second.payload);

    expect(await getFile(first.payload.uploadId)).toBeUndefined();
    const file = await getFile(second.payload.uploadId);
    expect(file.status).toBe("ready");
    expect(file.storageKey).toBe(`models/${modelId}/${file.id}.glb`);
    expect(await storage.head(oldKey)).toBeNull();
    expect((await storage.getBuffer(file.storageKey)).equals(body)).toBe(true);
    expect(
      ((await getModel(modelId)).stats as { triangles: number }).triangles,
    ).toBe(86);
  });

  it("leaves the old ready object unchanged when promotion fails", async () => {
    const { actor, modelId } = await setup();
    const cube = fixture("cube.glb");
    const first = await upload(actor, modelId, "glb", "cube.glb", cube);
    await validateUpload(deps(), first.payload);
    const old = await getFile(first.payload.uploadId);

    const second = await upload(
      actor,
      modelId,
      "glb",
      "chair.glb",
      fixture("chair.glb"),
    );
    // A new createUpload replaces the pending row right after the final put, so promotion fails.
    const racing = {
      ...storage,
      put: async (key: string, body: Buffer, type: string) => {
        await storage.put(key, body, type);
        if (key.startsWith("models/") && key !== old.storageKey) {
          await createUpload(ctx.db, storage, actor, modelId, {
            kind: "glb",
            filename: "other.glb",
            sizeBytes: 10,
            contentType: "model/gltf-binary",
          });
        }
      },
    };
    await validateUpload(
      { db: ctx.db, storage: racing, enqueue: noQueue() },
      second.payload,
    );

    expect((await storage.getBuffer(old.storageKey)).equals(cube)).toBe(true);
    const after = await getFile(old.id);
    expect(after.status).toBe("ready");
    expect(after.sha256).toBe(old.sha256);
    expect(after.sizeBytes).toBe(old.sizeBytes);
    expect(
      await storage.head(`models/${modelId}/${second.payload.uploadId}.glb`),
    ).toBeNull();
  });

  it("rejects an object that grew after completeUpload", async () => {
    const { actor, modelId } = await setup();
    const small = fixture("cube.glb");
    const { up, payload } = await upload(
      actor,
      modelId,
      "glb",
      "cube.glb",
      small,
    );
    // A presigned PUT does not sign Content-Length, so the client can send more bytes.
    const bigger = Buffer.concat([small, Buffer.alloc(4096)]);
    expect((await putToUrl(up.uploadUrl, bigger, up.headers)).ok).toBe(true);
    await validateUpload(deps(), payload);
    const file = await getFile(payload.uploadId);
    expect(file.status).toBe("rejected");
    expect(
      (file.validationReport as { reasons: string[] }).reasons.join(" "),
    ).toMatch(/larger/i);
  });
});

describe("validate-upload for other files", () => {
  it("accepts a zip by its header and never unpacks it", async () => {
    const { actor, modelId } = await setup();
    const body = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      Buffer.alloc(30),
    ]);
    const { payload } = await upload(actor, modelId, "zip", "pack.zip", body);
    await validateUpload(deps(), payload);
    const file = await getFile(payload.uploadId);
    expect(file.status).toBe("ready");
    expect(file.storageKey).toBe(`models/${modelId}/${file.id}.zip`);
    expect((await getModel(modelId)).status).toBe("draft");
  });

  it("rejects a zip with the wrong header and keeps the model status", async () => {
    const { actor, modelId } = await setup();
    const { payload } = await upload(
      actor,
      modelId,
      "zip",
      "pack.zip",
      Buffer.from("not a zip at all"),
    );
    await validateUpload(deps(), payload);
    expect((await getFile(payload.uploadId)).status).toBe("rejected");
    expect((await getModel(modelId)).status).toBe("draft");
  });
});

describe("validate-upload for images", () => {
  it("re-encodes a PNG to WebP without EXIF", async () => {
    const { actor, modelId } = await setup();
    const { payload } = await upload(
      actor,
      modelId,
      "image",
      "reference.png",
      fixture("reference.png"),
    );
    await validateUpload(deps(), payload);
    const [row] = await ctx.db
      .select()
      .from(modelMedia)
      .where(eq(modelMedia.id, payload.uploadId));
    expect(row.status).toBe("ready");
    expect(row.storageKey).toBe(`media/${modelId}/${row.id}.webp`);
    expect(row.width).toBe(64);
    expect(row.height).toBe(48);
    const stored = await storage.getBuffer(row.storageKey);
    expect(row.sizeBytes).toBe(stored.length);
    const meta = await sharp(stored).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
  });

  it("rejects SVG content sent as an image", async () => {
    const { actor, modelId } = await setup();
    const { payload } = await upload(
      actor,
      modelId,
      "image",
      "evil.png",
      fixture("evil.svg"),
    );
    await validateUpload(deps(), payload);
    const [row] = await ctx.db
      .select()
      .from(modelMedia)
      .where(eq(modelMedia.id, payload.uploadId));
    expect(row.status).toBe("rejected");
  });
});

describe("promoteValidatedFile race guard", () => {
  it("throws conflict when a new upload changed the storage key", async () => {
    const { actor, modelId } = await setup();
    const first = await upload(
      actor,
      modelId,
      "glb",
      "cube.glb",
      fixture("cube.glb"),
    );
    const staged = (await getFile(first.payload.uploadId)).storageKey;
    // A change of the storage key while the worker validates.
    await ctx.db
      .update(modelFile)
      .set({
        storageKey: `staging/${modelId}/${first.payload.uploadId}/other.glb`,
      })
      .where(eq(modelFile.id, first.payload.uploadId));
    let code: string | null = null;
    try {
      await promoteValidatedFile(ctx.db, first.payload.uploadId, staged);
    } catch (error) {
      code = error instanceof AppError ? error.code : String(error);
    }
    expect(code).toBe("conflict");
    expect((await getFile(first.payload.uploadId)).status).toBe("pending");
  });
});

describe("cleanup jobs", () => {
  it("removes staging objects older than 24 hours and keeps newer ones", async () => {
    const run = randomUUID();
    const oldKey = `staging/cleanup-${run}/old.bin`;
    const newKey = `staging/cleanup-${run}/new.bin`;
    await storage.put(oldKey, Buffer.from("old"), "application/octet-stream");
    await new Promise((r) => setTimeout(r, 3000));
    await storage.put(newKey, Buffer.from("new"), "application/octet-stream");
    // The clock is 24 hours ahead, less 1.5 s, so only the first object is older than 24 hours.
    await cleanupStaging(
      deps(),
      new Date(Date.now() + 24 * 3600 * 1000 - 1500),
    );
    expect(await storage.head(oldKey)).toBeNull();
    expect(await storage.head(newKey)).toEqual({ size: 3 });
    await storage.remove(newKey);
  });

  it("keeps a staging object that a ready row still uses", async () => {
    const { modelId } = await setup();
    const key = `staging/${modelId}/${randomUUID()}/kept.glb`;
    await storage.put(key, Buffer.from("x"), "model/gltf-binary");
    await ctx.db
      .insert(modelFile)
      .values({ modelId, kind: "glb", storageKey: key, status: "ready" });
    await cleanupStaging(deps(), new Date(Date.now() + 48 * 3600 * 1000));
    expect(await storage.head(key)).toEqual({ size: 1 });
  });

  it("purges models deleted more than 30 days ago and keeps newer deletions", async () => {
    const a = await setup();
    const b = await setup();
    const day = 24 * 3600 * 1000;
    const keyA = `models/${a.modelId}/glb.glb`;
    const keyB = `models/${b.modelId}/glb.glb`;
    for (const [id, key] of [
      [a.modelId, keyA],
      [b.modelId, keyB],
    ] as const) {
      await storage.put(key, Buffer.from("x"), "model/gltf-binary");
      await ctx.db
        .insert(modelFile)
        .values({ modelId: id, kind: "glb", storageKey: key, status: "ready" });
    }
    await ctx.db
      .update(model)
      .set({ deletedAt: new Date(Date.now() - 31 * day) })
      .where(eq(model.id, a.modelId));
    await ctx.db
      .update(model)
      .set({ deletedAt: new Date(Date.now() - 29 * day) })
      .where(eq(model.id, b.modelId));
    await purgeDeleted(deps());
    expect(await getModel(a.modelId)).toBeUndefined();
    expect(await storage.head(keyA)).toBeNull();
    expect(await getModel(b.modelId)).toBeDefined();
    expect(await storage.head(keyB)).toEqual({ size: 1 });
  });
});

describe("phase 6 debt", () => {
  it("getBuffer reads up to the cap, throws above it, and reads an empty object", async () => {
    const run = randomUUID();
    const key = `staging/debt-${run}/a.bin`;
    await storage.put(key, Buffer.alloc(100, 1), "application/octet-stream");
    expect((await storage.getBuffer(key, 100)).length).toBe(100);
    await expect(storage.getBuffer(key, 99)).rejects.toBeInstanceOf(
      ObjectTooLargeError,
    );
    const empty = `staging/debt-${run}/empty.bin`;
    await storage.put(empty, Buffer.alloc(0), "application/octet-stream");
    expect((await storage.getBuffer(empty, 10)).length).toBe(0);
  });

  it("rethrows a transient error while a retry is left and rejects after the last one", async () => {
    const { actor, modelId } = await setup();
    const { payload } = await upload(
      actor,
      modelId,
      "glb",
      "cube.glb",
      fixture("cube.glb"),
    );
    const flaky = {
      ...storage,
      getBuffer: async () => {
        throw new Error("network reset");
      },
    };
    const flakyDeps = { db: ctx.db, storage: flaky, enqueue: noQueue() };

    await expect(
      validateUpload(flakyDeps, payload, { retryCount: 0, retryLimit: 3 }),
    ).rejects.toThrow("network reset");
    expect((await getFile(payload.uploadId)).status).toBe("pending");
    expect((await getModel(modelId)).status).toBe("processing");

    await validateUpload(flakyDeps, payload, { retryCount: 3, retryLimit: 3 });
    expect((await getFile(payload.uploadId)).status).toBe("rejected");
    expect((await getModel(modelId)).status).toBe("failed");
  });

  it("marks the pending rows of removed abandoned staging objects as rejected", async () => {
    const { actor, modelId } = await setup();
    const file = await upload(
      actor,
      modelId,
      "glb",
      "cube.glb",
      fixture("cube.glb"),
    );
    const image = await createUpload(ctx.db, storage, actor, modelId, {
      kind: "image",
      filename: "ref.png",
      sizeBytes: 10,
      contentType: "image/png",
    });
    const [mediaRow] = await ctx.db
      .select()
      .from(modelMedia)
      .where(eq(modelMedia.id, image.uploadId));
    await storage.put(mediaRow.storageKey, Buffer.alloc(10), "image/png");

    await cleanupStaging(deps(), new Date(Date.now() + 25 * 3600 * 1000));

    expect((await getFile(file.payload.uploadId)).status).toBe("rejected");
    const [media] = await ctx.db
      .select()
      .from(modelMedia)
      .where(eq(modelMedia.id, image.uploadId));
    expect(media.status).toBe("rejected");
  });

  it("sets the model thumbnail from a ready thumbnail media row once", async () => {
    const { actor, modelId } = await setup();
    const png = fixture("reference.png");
    const mk = async () => {
      const up = await createUpload(ctx.db, storage, actor, modelId, {
        kind: "image",
        filename: "thumb.png",
        sizeBytes: png.length,
        contentType: "image/png",
        role: "thumbnail",
      });
      expect((await putToUrl(up.uploadUrl, png, up.headers)).ok).toBe(true);
      await completeUpload(ctx.db, storage, actor, modelId, up.uploadId, {
        enqueue: noQueue(),
      });
      await validateUpload(deps(), {
        modelId,
        uploadId: up.uploadId,
        target: "media",
      });
      return up.uploadId;
    };
    const first = await mk();
    expect((await getModel(modelId)).thumbnailMediaId).toBe(first);
    await mk();
    expect((await getModel(modelId)).thumbnailMediaId).toBe(first);
  });
});

type KeyUpdateMode = "throw" | "no-row" | "delete-file";

/**
 * Wraps the db so that only the update which stores the final key misbehaves.
 * `throw` fails it, `no-row` makes it match no row, and `delete-file` lets it
 * work and then deletes the file row, as a concurrent delete would.
 */
function dbWithKeyUpdate(mode: KeyUpdateMode, fileId: string): typeof ctx.db {
  const bound = <T extends object>(target: T, name: string | symbol) => {
    const value = Reflect.get(target, name);
    return typeof value === "function" ? value.bind(target) : value;
  };
  return new Proxy(ctx.db, {
    get(target, prop) {
      if (prop !== "update") return bound(target, prop);
      return (table: Parameters<typeof ctx.db.update>[0]) => {
        const builder = ctx.db.update(table);
        return new Proxy(builder, {
          get(b, name) {
            if (name !== "set") return bound(b, name);
            return (values: Record<string, unknown>) => {
              if (!("storageKey" in values)) return b.set(values as never);
              if (mode === "throw") throw new Error("db down");
              const set = b.set(values as never);
              return new Proxy(set, {
                get(s, setName) {
                  if (setName !== "where") return bound(s, setName);
                  return (cond: never) => {
                    const where = s.where(
                      mode === "no-row" ? eq(modelFile.id, randomUUID()) : cond,
                    );
                    return new Proxy(where, {
                      get(w, whereName) {
                        if (whereName !== "returning" || mode !== "delete-file")
                          return bound(w, whereName);
                        return async (...args: never[]) => {
                          const rows = await (
                            w.returning as (...a: never[]) => Promise<unknown[]>
                          )(...args);
                          await ctx.db
                            .delete(modelFile)
                            .where(eq(modelFile.id, fileId));
                          return rows;
                        };
                      },
                    });
                  };
                },
              });
            };
          },
        });
      };
    },
  }) as typeof ctx.db;
}

describe("kit rebuild hook", () => {
  it("keeps the promoted file ready with its final object when the kit queue throws", async () => {
    const { actor, modelId } = await setup();
    await createKit(
      ctx.db,
      actor,
      { title: "Hook kit", models: [modelId] },
      { enqueue: noQueue() },
    );
    const { up, payload } = await upload(
      actor,
      modelId,
      "glb",
      "cube.glb",
      fixture("cube.glb"),
    );
    const enqueue = vi.fn<Enqueue>(async (name) => {
      if (name === "build-kit-zip") throw new Error("queue down");
    });
    await validateUpload(deps(enqueue), payload);
    const file = await getFile(up.uploadId);
    expect(file.status).toBe("ready");
    expect(file.storageKey).toBe(`models/${modelId}/${up.uploadId}.glb`);
    expect(await storage.head(file.storageKey)).not.toBeNull();
    expect(enqueue).toHaveBeenCalledWith(
      "build-kit-zip",
      { kitId: expect.any(String) },
      expect.anything(),
    );
  });

  it("queues the kit build only after the model is ready", async () => {
    const { actor, modelId } = await setup();
    await createKit(
      ctx.db,
      actor,
      { title: "Late hook", models: [modelId] },
      { enqueue: noQueue() },
    );
    const { payload } = await upload(
      actor,
      modelId,
      "glb",
      "cube.glb",
      fixture("cube.glb"),
    );
    const seen: string[] = [];
    const enqueue = vi.fn<Enqueue>(async (name) => {
      if (name === "build-kit-zip") seen.push((await getModel(modelId)).status);
    });
    await validateUpload(deps(enqueue), payload);
    expect(seen).toEqual(["ready"]);
  });

  it("queues no kit build when the final key update fails", async () => {
    const { actor, modelId } = await setup();
    await createKit(
      ctx.db,
      actor,
      { title: "No hook", models: [modelId] },
      { enqueue: noQueue() },
    );
    const { payload } = await upload(
      actor,
      modelId,
      "glb",
      "cube.glb",
      fixture("cube.glb"),
    );
    const failingDb = dbWithKeyUpdate("throw", payload.uploadId);
    const enqueue = noQueue();
    await validateUpload({ db: failingDb, storage, enqueue }, payload);
    expect(
      enqueue.mock.calls.filter(([name]) => name === "build-kit-zip"),
    ).toHaveLength(0);
    expect((await getFile(payload.uploadId)).status).toBe("ready");
  });

  it("queues the kit build even when the thumbnail queue fails", async () => {
    const { actor, modelId } = await setup();
    await createKit(
      ctx.db,
      actor,
      { title: "Thumb fail", models: [modelId] },
      { enqueue: noQueue() },
    );
    const { payload } = await upload(
      actor,
      modelId,
      "glb",
      "cube.glb",
      fixture("cube.glb"),
    );
    const enqueue = vi.fn<Enqueue>(async (name) => {
      if (name === "render-thumbnail") throw new Error("queue down");
    });
    await expect(validateUpload(deps(enqueue), payload)).rejects.toThrow();
    expect(enqueue).toHaveBeenCalledWith(
      "build-kit-zip",
      { kitId: expect.any(String) },
      expect.anything(),
    );
  });

  it("queues no kit build when the final key update matches no row", async () => {
    const { actor, modelId } = await setup();
    await createKit(
      ctx.db,
      actor,
      { title: "No row", models: [modelId] },
      { enqueue: noQueue() },
    );
    const { payload } = await upload(
      actor,
      modelId,
      "glb",
      "cube.glb",
      fixture("cube.glb"),
    );
    const enqueue = noQueue();
    await validateUpload(
      { db: dbWithKeyUpdate("no-row", payload.uploadId), storage, enqueue },
      payload,
    );
    expect(
      enqueue.mock.calls.filter(([name]) => name === "build-kit-zip"),
    ).toHaveLength(0);
  });

  it("queues no kit build when the GLB status update matches no row", async () => {
    const { actor, modelId } = await setup();
    await createKit(
      ctx.db,
      actor,
      { title: "No publish", models: [modelId] },
      { enqueue: noQueue() },
    );
    const { payload } = await upload(
      actor,
      modelId,
      "glb",
      "cube.glb",
      fixture("cube.glb"),
    );
    const enqueue = noQueue();
    await validateUpload(
      {
        db: dbWithKeyUpdate("delete-file", payload.uploadId),
        storage,
        enqueue,
      },
      payload,
    );
    expect(await getFile(payload.uploadId)).toBeUndefined();
    expect(
      enqueue.mock.calls.filter(([name]) => name === "build-kit-zip"),
    ).toHaveLength(0);
    expect(enqueue).not.toHaveBeenCalledWith(
      "embed-model",
      expect.anything(),
      expect.anything(),
    );
  });
});
