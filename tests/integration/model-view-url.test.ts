import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { downloadEvent, model, modelFile } from "@/server/db/schema";
import { AppError } from "@/server/services/errors";
import { createModel, getModelViewUrl } from "@/server/services/models";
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

async function setup(withGlb = true) {
  const owner = await createTestUser(ctx.db);
  const ownerActor = actorOf(owner.id);
  const created = await createModel(ctx.db, ownerActor, { title: "Reindeer" });
  const key = `models/${created.id}/glb.glb`;
  await storage.put(key, Buffer.from("glb-bytes"), "model/gltf-binary");
  await ctx.db
    .update(model)
    .set({ status: "ready" })
    .where(eq(model.id, created.id));
  if (withGlb) {
    await ctx.db.insert(modelFile).values({
      modelId: created.id,
      kind: "glb",
      storageKey: key,
      sizeBytes: 9,
      status: "ready",
    });
  }
  return { created, ownerActor };
}

describe("getModelViewUrl", () => {
  it("returns a URL for a ready GLB and writes no download event", async () => {
    const { created } = await setup();
    const url = await getModelViewUrl(ctx.db, storage, null, created.slug);
    expect(url).toMatch(/^https?:\/\//);
    const events = await ctx.db
      .select()
      .from(downloadEvent)
      .where(eq(downloadEvent.modelId, created.id));
    expect(events).toEqual([]);
    const [row] = await ctx.db
      .select({ count: model.downloadCount })
      .from(model)
      .where(eq(model.id, created.id));
    expect(row.count).toBe(0);
  });

  it("returns null when no ready GLB exists", async () => {
    const { created } = await setup(false);
    expect(await getModelViewUrl(ctx.db, storage, null, created.id)).toBeNull();
  });

  it("returns not_found for an anonymous viewer of a hidden model", async () => {
    const { created, ownerActor } = await setup();
    await ctx.db
      .update(model)
      .set({ status: "hidden" })
      .where(eq(model.id, created.id));
    const error = await getModelViewUrl(
      ctx.db,
      storage,
      null,
      created.id,
    ).catch((e) => e);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("not_found");
    expect(
      await getModelViewUrl(ctx.db, storage, ownerActor, created.id),
    ).toMatch(/^https?:\/\//);
  });
});
