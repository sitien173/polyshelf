import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { downloadEvent, model, modelFile } from "@/server/db/schema";
import { createDownload } from "@/server/services/downloads";
import { AppError } from "@/server/services/errors";
import { createUpload } from "@/server/services/files";
import { createModel, setModelHidden } from "@/server/services/models";
import type { Actor } from "@/server/services/types";
import { createTestUser } from "./helpers/auth";
import { setupTestDb } from "./helpers/db";
import { createTestStorage } from "./helpers/storage";

const ctx = setupTestDb();
const storage = createTestStorage();

function actorOf(userId: string, extra: Partial<Actor> = {}): Actor {
  return {
    userId,
    role: "user",
    apiKeyId: null,
    permission: "read+write",
    channel: "web",
    ...extra,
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

const BODY = Buffer.from("glb-bytes-0123456789");

async function setup() {
  const owner = await createTestUser(ctx.db);
  const downloader = await createTestUser(ctx.db);
  const ownerActor = actorOf(owner.id);
  const created = await createModel(ctx.db, ownerActor, { title: "Reindeer" });
  const key = `models/${created.id}/glb.glb`;
  await storage.put(key, BODY, "model/gltf-binary");
  await ctx.db
    .update(model)
    .set({ status: "ready" })
    .where(eq(model.id, created.id));
  await ctx.db.insert(modelFile).values({
    modelId: created.id,
    kind: "glb",
    storageKey: key,
    sizeBytes: BODY.length,
    sha256: "abc123",
    status: "ready",
  });
  return { created, ownerActor, downloader: actorOf(downloader.id) };
}

describe("createDownload", () => {
  it("throws unauthorized without an actor", async () => {
    const { created } = await setup();
    expect(
      await code(
        createDownload(ctx.db, storage, null as never, created.id, "glb"),
      ),
    ).toBe("unauthorized");
    const events = await ctx.db
      .select()
      .from(downloadEvent)
      .where(eq(downloadEvent.modelId, created.id));
    expect(events).toEqual([]);
  });

  it("records one event, adds 1 to download_count, and returns an attachment URL", async () => {
    const { created, downloader } = await setup();
    const actor = actorOf(downloader.userId, {
      apiKeyId: "key-1",
      channel: "rest",
    });
    const result = await createDownload(
      ctx.db,
      storage,
      actor,
      created.slug,
      "glb",
    );

    expect(result.filename).toBe(`${created.slug}.glb`);
    expect(result.sizeBytes).toBe(BODY.length);
    expect(result.sha256).toBe("abc123");
    const ttl = new Date(result.expiresAt).getTime() - Date.now();
    expect(ttl).toBeGreaterThan(290_000);
    expect(ttl).toBeLessThanOrEqual(300_000);
    expect(new URL(result.url).origin).toBe(process.env.S3_PUBLIC_ENDPOINT);

    const response = await fetch(result.url);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe(
      `attachment; filename="${created.slug}.glb"`,
    );
    expect(Buffer.from(await response.arrayBuffer()).equals(BODY)).toBe(true);

    const events = await ctx.db
      .select()
      .from(downloadEvent)
      .where(eq(downloadEvent.modelId, created.id));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      userId: downloader.userId,
      apiKeyId: "key-1",
      channel: "rest",
    });
    const [row] = await ctx.db
      .select()
      .from(model)
      .where(eq(model.id, created.id));
    expect(row.downloadCount).toBe(1);

    await createDownload(ctx.db, storage, downloader, created.id, "glb");
    const [again] = await ctx.db
      .select()
      .from(model)
      .where(eq(model.id, created.id));
    expect(again.downloadCount).toBe(2);
  });

  it("keeps serving the ready file while a replacement is pending", async () => {
    const { created, ownerActor, downloader } = await setup();
    await createUpload(ctx.db, storage, ownerActor, created.id, {
      kind: "glb",
      filename: "next.glb",
      sizeBytes: 10,
      contentType: "model/gltf-binary",
    });
    const result = await createDownload(
      ctx.db,
      storage,
      downloader,
      created.id,
      "glb",
    );
    expect(result.sha256).toBe("abc123");
    const response = await fetch(result.url);
    expect(Buffer.from(await response.arrayBuffer()).equals(BODY)).toBe(true);
  });

  it("requires a ready file of the requested format", async () => {
    const { created, downloader } = await setup();
    expect(
      await code(
        createDownload(ctx.db, storage, downloader, created.id, "fbx"),
      ),
    ).toBe("not_found");
    await ctx.db.insert(modelFile).values({
      modelId: created.id,
      kind: "obj",
      storageKey: "staging/x",
      status: "pending",
    });
    expect(
      await code(
        createDownload(ctx.db, storage, downloader, created.id, "obj"),
      ),
    ).toBe("not_found");
    const [row] = await ctx.db
      .select()
      .from(model)
      .where(eq(model.id, created.id));
    expect(row.downloadCount).toBe(0);
  });

  it("hides a hidden model from other users", async () => {
    const { created, downloader } = await setup();
    const admin = await createTestUser(ctx.db, { role: "admin" });
    await setModelHidden(
      ctx.db,
      actorOf(admin.id, { role: "admin" }),
      created.id,
      true,
    );
    expect(
      await code(
        createDownload(ctx.db, storage, downloader, created.id, "glb"),
      ),
    ).toBe("not_found");
  });

  it("rate limits downloads per user", async () => {
    const { created, downloader } = await setup();
    for (let i = 0; i < 120; i++) {
      await createDownload(ctx.db, storage, downloader, created.id, "glb");
    }
    expect(
      await code(
        createDownload(ctx.db, storage, downloader, created.id, "glb"),
      ),
    ).toBe("rate_limited");
    const [row] = await ctx.db
      .select()
      .from(model)
      .where(eq(model.id, created.id));
    expect(row.downloadCount).toBe(120);
  });
});
