import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { getEnv } from "@/lib/env";
import {
  downloadEvent,
  model,
  modelFile,
  modelMedia,
} from "@/server/db/schema";
import type { Enqueue } from "@/server/queue/boss";
import { AppError } from "@/server/services/errors";
import {
  completeUpload,
  createUpload,
  promoteValidatedFile,
  safeFilename,
} from "@/server/services/files";
import { createModel } from "@/server/services/models";
import type { Actor } from "@/server/services/types";
import { createTestUser } from "./helpers/auth";
import { setupTestDb } from "./helpers/db";
import { createTestStorage, putToUrl } from "./helpers/storage";

process.env.USER_STORAGE_CAP_BYTES = "1000";
process.env.USER_DAILY_UPLOADS = "5";

const ctx = setupTestDb();
const storage = createTestStorage();

function actorOf(
  userId: string,
  role: "user" | "admin" = "user",
  permission: Actor["permission"] = "read+write",
): Actor {
  return { userId, role, apiKeyId: null, permission, channel: "web" };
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

const makeEnqueue = () => vi.fn<Enqueue>(async () => {});

async function setup() {
  const owner = await createTestUser(ctx.db);
  const other = await createTestUser(ctx.db);
  const ownerActor = actorOf(owner.id);
  const created = await createModel(ctx.db, ownerActor, { title: "Upload me" });
  return { ownerActor, otherActor: actorOf(other.id), created };
}

const glbInput = (sizeBytes: number, filename = "cube.glb") => ({
  kind: "glb" as const,
  filename,
  sizeBytes,
  contentType: "model/gltf-binary",
});

describe("storage adapter", () => {
  it("round-trips objects through presigned URLs and plain calls", async () => {
    const run = randomBytes(4).toString("hex");
    const prefix = `models/adapter-${run}/`;
    const key = `staging/adapter-${run}/a.bin`;
    const body = randomBytes(32);
    const url = await storage.presignPut(key, "application/octet-stream", 900);
    expect(new URL(url).origin).toBe(process.env.S3_PUBLIC_ENDPOINT);
    expect(new URL(url).pathname.startsWith(`/${process.env.S3_BUCKET}/`)).toBe(
      true,
    );
    expect(new URL(url).searchParams.get("X-Amz-Expires")).toBe("900");

    expect(await storage.head(key)).toBeNull();
    const put = await putToUrl(url, body, {
      "Content-Type": "application/octet-stream",
    });
    expect(put.status).toBe(200);
    expect(await storage.head(key)).toEqual({ size: 32 });
    expect((await storage.getBuffer(key)).equals(body)).toBe(true);

    const get = await fetch(await storage.presignGet(key, "my model.glb", 300));
    expect(get.status).toBe(200);
    expect(get.headers.get("content-disposition")).toBe(
      'attachment; filename="my model.glb"',
    );

    const moved = `${prefix}a.bin`;
    await storage.move(key, moved);
    expect(await storage.head(key)).toBeNull();
    expect(await storage.head(moved)).toEqual({ size: 32 });

    await storage.put(`${moved}.copy`, Buffer.from("x"), "text/plain");
    expect(
      await storage.listOlderThan(prefix, new Date(Date.now() + 60_000)),
    ).toContain(moved);
    expect(
      await storage.listOlderThan(prefix, new Date(Date.now() - 60_000)),
    ).toEqual([]);

    await storage.remove(`${moved}.copy`);
    await storage.remove(moved);
    expect(await storage.head(moved)).toBeNull();
  });
});

describe("safeFilename", () => {
  it("keeps one safe path segment", () => {
    expect(safeFilename("../../etc/passwd")).toBe("passwd");
    expect(safeFilename("C:\\x\\..\\evil.glb")).toBe("evil.glb");
    expect(safeFilename("my cube (v2).glb")).toBe("my_cube_v2_.glb");
    expect(safeFilename("..")).toBe("file");
    expect(safeFilename("a..b.glb")).toBe("a.b.glb");
    expect(safeFilename("é.glb")).toBe("e.glb");
    expect(safeFilename(`${"a".repeat(300)}.glb`)).toHaveLength(100);
    expect(safeFilename(`${"a".repeat(300)}.glb`).endsWith(".glb")).toBe(true);
  });
});

describe("createUpload", () => {
  it("rejects a GLB above MAX_GLB_BYTES with payload_too_large", async () => {
    const { ownerActor, created } = await setup();
    expect(
      await code(
        createUpload(
          ctx.db,
          storage,
          ownerActor,
          created.id,
          glbInput(getEnv().MAX_GLB_BYTES + 1),
        ),
      ),
    ).toBe("payload_too_large");
  });

  it("applies the image cap and rejects a bad extension or content type", async () => {
    const { ownerActor, created } = await setup();
    const image = {
      kind: "image" as const,
      filename: "a.png",
      sizeBytes: 10,
      contentType: "image/png",
    };
    expect(
      await code(
        createUpload(ctx.db, storage, ownerActor, created.id, {
          ...image,
          sizeBytes: getEnv().MAX_IMAGE_BYTES + 1,
        }),
      ),
    ).toBe("payload_too_large");
    expect(
      await code(
        createUpload(ctx.db, storage, ownerActor, created.id, {
          ...image,
          filename: "a.svg",
          contentType: "image/svg+xml",
        }),
      ),
    ).toBe("invalid_input");
    expect(
      await code(
        createUpload(
          ctx.db,
          storage,
          ownerActor,
          created.id,
          glbInput(10, "a.obj"),
        ),
      ),
    ).toBe("invalid_input");
  });

  it("blocks another user and a read-only key", async () => {
    const { ownerActor, otherActor, created } = await setup();
    expect(
      await code(
        createUpload(ctx.db, storage, otherActor, created.id, glbInput(10)),
      ),
    ).toBe("forbidden");
    expect(
      await code(
        createUpload(
          ctx.db,
          storage,
          { ...ownerActor, permission: "read" },
          created.id,
          glbInput(10),
        ),
      ),
    ).toBe("forbidden");
  });

  it("inserts a pending row under staging with a sanitized filename", async () => {
    const { ownerActor, created } = await setup();
    const result = await createUpload(
      ctx.db,
      storage,
      ownerActor,
      created.slug,
      glbInput(10, "../../../etc/cube model.glb"),
    );
    expect(result.target).toBe("file");
    expect(result.method).toBe("PUT");
    expect(result.headers).toEqual({ "Content-Type": "model/gltf-binary" });
    const ttl = new Date(result.expiresAt).getTime() - Date.now();
    expect(ttl).toBeGreaterThan(890_000);
    expect(ttl).toBeLessThanOrEqual(900_000);

    const [row] = await ctx.db
      .select()
      .from(modelFile)
      .where(eq(modelFile.id, result.uploadId));
    expect(row.status).toBe("pending");
    expect(row.kind).toBe("glb");
    expect(row.storageKey).toBe(
      `staging/${created.id}/${result.uploadId}/cube_model.glb`,
    );
    expect(row.storageKey).not.toContain("..");
    expect(new URL(result.uploadUrl).pathname).toContain(row.storageKey);
  });

  it("replaces the open row with a new row when the same kind is uploaded again", async () => {
    const { ownerActor, created } = await setup();
    const first = await createUpload(
      ctx.db,
      storage,
      ownerActor,
      created.id,
      glbInput(10, "one.glb"),
    );
    const second = await createUpload(
      ctx.db,
      storage,
      ownerActor,
      created.id,
      glbInput(20, "two.glb"),
    );
    expect(second.uploadId).not.toBe(first.uploadId);
    const rows = await ctx.db
      .select()
      .from(modelFile)
      .where(eq(modelFile.modelId, created.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(second.uploadId);
    expect(rows[0].storageKey).toContain("two.glb");
    expect(rows[0].sizeBytes).toBe(20);
  });

  it("enforces the per-user storage cap", async () => {
    const { ownerActor, created } = await setup();
    await createUpload(ctx.db, storage, ownerActor, created.id, glbInput(600));
    expect(
      await code(
        createUpload(ctx.db, storage, ownerActor, created.id, {
          kind: "obj",
          filename: "a.obj",
          sizeBytes: 600,
          contentType: "model/obj",
        }),
      ),
    ).toBe("payload_too_large");
    // Replacing the same kind does not double count.
    await createUpload(ctx.db, storage, ownerActor, created.id, glbInput(900));
  });

  it("enforces the daily upload cap", async () => {
    const { ownerActor, created } = await setup();
    for (let i = 0; i < 5; i++) {
      await createUpload(ctx.db, storage, ownerActor, created.id, glbInput(10));
    }
    expect(
      await code(
        createUpload(ctx.db, storage, ownerActor, created.id, glbInput(10)),
      ),
    ).toBe("rate_limited");
  });

  it("inserts a pending media row for an image", async () => {
    const { ownerActor, created } = await setup();
    const result = await createUpload(ctx.db, storage, ownerActor, created.id, {
      kind: "image",
      filename: "ref.png",
      sizeBytes: 10,
      contentType: "image/png",
      role: "reference",
    });
    expect(result.target).toBe("media");
    const [row] = await ctx.db
      .select()
      .from(modelMedia)
      .where(eq(modelMedia.id, result.uploadId));
    expect(row.status).toBe("pending");
    expect(row.role).toBe("reference");
    expect(row.storageKey).toBe(
      `staging/${created.id}/${result.uploadId}/ref.png`,
    );
  });
});

describe("completeUpload", () => {
  it("leaves the file pending, sets the model processing, and queues one job", async () => {
    const { ownerActor, created } = await setup();
    const body = randomBytes(10);
    const up = await createUpload(
      ctx.db,
      storage,
      ownerActor,
      created.id,
      glbInput(10),
    );
    const put = await putToUrl(up.uploadUrl, body, up.headers);
    expect(put.status).toBe(200);

    const enqueue = makeEnqueue();
    const result = await completeUpload(
      ctx.db,
      storage,
      ownerActor,
      created.id,
      up.uploadId,
      { enqueue },
    );
    expect(result).toEqual({ status: "processing" });

    const [file] = await ctx.db
      .select()
      .from(modelFile)
      .where(eq(modelFile.id, up.uploadId));
    expect(file.status).toBe("pending");
    expect(file.sizeBytes).toBe(10);
    const [row] = await ctx.db
      .select()
      .from(model)
      .where(eq(model.id, created.id));
    expect(row.status).toBe("processing");
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith(
      "validate-upload",
      { modelId: created.id, uploadId: up.uploadId, target: "file" },
      { singletonKey: up.uploadId },
    );
  });

  it("rejects an object larger than declared, removes it, and queues nothing", async () => {
    const { ownerActor, created } = await setup();
    const up = await createUpload(
      ctx.db,
      storage,
      ownerActor,
      created.id,
      glbInput(10),
    );
    await putToUrl(up.uploadUrl, randomBytes(20), up.headers);
    const [row] = await ctx.db
      .select()
      .from(modelFile)
      .where(eq(modelFile.id, up.uploadId));

    const enqueue = makeEnqueue();
    expect(
      await code(
        completeUpload(ctx.db, storage, ownerActor, created.id, up.uploadId, {
          enqueue,
        }),
      ),
    ).toBe("payload_too_large");
    expect(await storage.head(row.storageKey)).toBeNull();
    expect(enqueue).not.toHaveBeenCalled();
    const [after] = await ctx.db
      .select()
      .from(modelFile)
      .where(eq(modelFile.id, up.uploadId));
    expect(after.status).toBe("rejected");
    const [m] = await ctx.db
      .select()
      .from(model)
      .where(eq(model.id, created.id));
    expect(m.status).toBe("draft");
  });

  it("fails when nothing was uploaded and when called twice", async () => {
    const { ownerActor, otherActor, created } = await setup();
    const up = await createUpload(
      ctx.db,
      storage,
      ownerActor,
      created.id,
      glbInput(10),
    );
    const enqueue = makeEnqueue();
    const run = (actor: Actor, id = up.uploadId) =>
      completeUpload(ctx.db, storage, actor, created.id, id, { enqueue });

    expect(await code(run(ownerActor))).toBe("invalid_input");
    expect(await code(run(otherActor))).toBe("forbidden");
    expect(await code(run(ownerActor, "not-a-uuid"))).toBe("not_found");
    expect(
      await code(run(ownerActor, "00000000-0000-4000-8000-000000000000")),
    ).toBe("not_found");
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("queues media uploads without changing the model status", async () => {
    const { ownerActor, created } = await setup();
    const up = await createUpload(ctx.db, storage, ownerActor, created.id, {
      kind: "image",
      filename: "ref.png",
      sizeBytes: 10,
      contentType: "image/png",
    });
    await putToUrl(up.uploadUrl, randomBytes(10), up.headers);
    const enqueue = makeEnqueue();
    await completeUpload(ctx.db, storage, ownerActor, created.id, up.uploadId, {
      enqueue,
    });
    expect(enqueue).toHaveBeenCalledWith(
      "validate-upload",
      { modelId: created.id, uploadId: up.uploadId, target: "media" },
      { singletonKey: up.uploadId },
    );
    const [m] = await ctx.db
      .select()
      .from(model)
      .where(eq(model.id, created.id));
    expect(m.status).toBe("draft");
    expect(
      await code(
        completeUpload(ctx.db, storage, ownerActor, created.id, up.uploadId, {
          enqueue,
        }),
      ),
    ).toBeNull();
  });
});

async function addReadyGlb(modelId: string, size = 10) {
  const key = `models/${modelId}/glb.glb`;
  await storage.put(key, randomBytes(size), "model/gltf-binary");
  const [row] = await ctx.db
    .insert(modelFile)
    .values({
      modelId,
      kind: "glb",
      storageKey: key,
      sizeBytes: size,
      sha256: "oldsha",
      status: "ready",
    })
    .returning();
  return row;
}

describe("replacing a ready file", () => {
  it("keeps the ready row unchanged and adds a separate pending row", async () => {
    const { ownerActor, created } = await setup();
    const ready = await addReadyGlb(created.id);
    const up = await createUpload(
      ctx.db,
      storage,
      ownerActor,
      created.id,
      glbInput(20, "new.glb"),
    );
    expect(up.uploadId).not.toBe(ready.id);

    const rows = await ctx.db
      .select()
      .from(modelFile)
      .where(eq(modelFile.modelId, created.id));
    expect(rows).toHaveLength(2);
    const [after] = rows.filter((r) => r.id === ready.id);
    expect(after).toEqual(ready);
    const pending = rows.find((r) => r.id === up.uploadId);
    expect(pending?.status).toBe("pending");
    expect(pending?.storageKey).toBe(
      `staging/${created.id}/${up.uploadId}/new.glb`,
    );

    // A second createUpload replaces the pending row with a new row, not the ready one.
    const again = await createUpload(
      ctx.db,
      storage,
      ownerActor,
      created.id,
      glbInput(30, "newer.glb"),
    );
    expect(again.uploadId).not.toBe(up.uploadId);
    const afterRows = await ctx.db
      .select()
      .from(modelFile)
      .where(eq(modelFile.modelId, created.id));
    expect(afterRows).toHaveLength(2);
    expect(afterRows.map((r) => r.id).sort()).toEqual(
      [ready.id, again.uploadId].sort(),
    );
  });

  it("promoteValidatedFile swaps the rows and returns the old key", async () => {
    const { ownerActor, created } = await setup();
    const ready = await addReadyGlb(created.id);
    const up = await createUpload(
      ctx.db,
      storage,
      ownerActor,
      created.id,
      glbInput(20, "new.glb"),
    );
    await ctx.db.insert(downloadEvent).values({
      modelId: created.id,
      fileId: ready.id,
      userId: ownerActor.userId,
      channel: "web",
    });

    const result = await promoteValidatedFile(ctx.db, up.uploadId);
    expect(result).toEqual({ replacedStorageKey: ready.storageKey });

    const rows = await ctx.db
      .select()
      .from(modelFile)
      .where(eq(modelFile.modelId, created.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(up.uploadId);
    expect(rows[0].status).toBe("ready");
    const events = await ctx.db
      .select()
      .from(downloadEvent)
      .where(eq(downloadEvent.modelId, created.id));
    expect(events).toHaveLength(1);
    expect(events[0].fileId).toBe(up.uploadId);
  });

  it("promoteValidatedFile returns null when nothing is replaced and rejects an unknown id", async () => {
    const { ownerActor, created } = await setup();
    const up = await createUpload(
      ctx.db,
      storage,
      ownerActor,
      created.id,
      glbInput(10),
    );
    expect(await promoteValidatedFile(ctx.db, up.uploadId)).toEqual({
      replacedStorageKey: null,
    });
    expect(
      await code(
        promoteValidatedFile(ctx.db, "00000000-0000-4000-8000-000000000000"),
      ),
    ).toBe("not_found");
  });
});

describe("media bytes", () => {
  const image = (sizeBytes: number) => ({
    kind: "image" as const,
    filename: "ref.png",
    sizeBytes,
    contentType: "image/png",
  });

  it("count toward the per-user storage cap", async () => {
    const { ownerActor, created } = await setup();
    await createUpload(ctx.db, storage, ownerActor, created.id, image(600));
    expect(
      await code(
        createUpload(ctx.db, storage, ownerActor, created.id, glbInput(600)),
      ),
    ).toBe("payload_too_large");
    expect(
      await code(
        createUpload(ctx.db, storage, ownerActor, created.id, image(600)),
      ),
    ).toBe("payload_too_large");
    await createUpload(ctx.db, storage, ownerActor, created.id, image(300));
  });

  it("store the declared size and reject an object above it", async () => {
    const { ownerActor, created } = await setup();
    const up = await createUpload(
      ctx.db,
      storage,
      ownerActor,
      created.id,
      image(10),
    );
    const [pending] = await ctx.db
      .select()
      .from(modelMedia)
      .where(eq(modelMedia.id, up.uploadId));
    expect(pending.sizeBytes).toBe(10);

    await putToUrl(up.uploadUrl, randomBytes(20), up.headers);
    const enqueue = makeEnqueue();
    expect(
      await code(
        completeUpload(ctx.db, storage, ownerActor, created.id, up.uploadId, {
          enqueue,
        }),
      ),
    ).toBe("payload_too_large");
    expect(await storage.head(pending.storageKey)).toBeNull();
    expect(enqueue).not.toHaveBeenCalled();
    const [after] = await ctx.db
      .select()
      .from(modelMedia)
      .where(eq(modelMedia.id, up.uploadId));
    expect(after.status).toBe("rejected");
  });

  it("store the real size at completeUpload", async () => {
    const { ownerActor, created } = await setup();
    const up = await createUpload(
      ctx.db,
      storage,
      ownerActor,
      created.id,
      image(50),
    );
    await putToUrl(up.uploadUrl, randomBytes(7), up.headers);
    await completeUpload(ctx.db, storage, ownerActor, created.id, up.uploadId, {
      enqueue: makeEnqueue(),
    });
    const [row] = await ctx.db
      .select()
      .from(modelMedia)
      .where(eq(modelMedia.id, up.uploadId));
    expect(row.sizeBytes).toBe(7);
  });
});
