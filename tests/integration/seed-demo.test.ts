import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { model, modelFile, modelTag, tag, user } from "@/server/db/schema";
import { seedDemo } from "@/server/db/seed-demo";
import { setupTestDb } from "./helpers/db";

const ctx = setupTestDb();

describe("seedDemo re-run", () => {
  it("replaces an open GLB row and restores the demo text and tags", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    await seedDemo(ctx.db);
    const [demo] = await ctx.db
      .select()
      .from(user)
      .where(eq(user.email, "demo@example.invalid"));
    const [chair] = await ctx.db
      .select()
      .from(model)
      .where(
        and(eq(model.ownerId, demo.id), eq(model.title, "Simple Wooden Chair")),
      );
    const original = { description: chair.description, prompt: chair.prompt };

    // A failed earlier run leaves a rejected GLB row and old text behind.
    await ctx.db.delete(modelFile).where(eq(modelFile.modelId, chair.id));
    await ctx.db.insert(modelFile).values({
      id: randomUUID(),
      modelId: chair.id,
      kind: "glb",
      storageKey: `staging/${chair.id}/old/chair.glb`,
      status: "rejected",
    });
    await ctx.db
      .update(model)
      .set({ description: "old text", prompt: "old prompt", status: "failed" })
      .where(eq(model.id, chair.id));
    await ctx.db.delete(modelTag).where(eq(modelTag.modelId, chair.id));

    await seedDemo(ctx.db);

    const files = await ctx.db
      .select()
      .from(modelFile)
      .where(eq(modelFile.modelId, chair.id));
    expect(files.map((f) => f.status)).toEqual(["ready"]);
    const [after] = await ctx.db
      .select()
      .from(model)
      .where(eq(model.id, chair.id));
    expect(after.status).toBe("ready");
    expect(after.description).toBe(original.description);
    expect(after.prompt).toBe(original.prompt);
    const tags = await ctx.db
      .select({ slug: tag.slug })
      .from(modelTag)
      .innerJoin(tag, eq(tag.id, modelTag.tagId))
      .where(eq(modelTag.modelId, chair.id));
    expect(tags.map((t) => t.slug).sort()).toEqual([
      "chair",
      "interior",
      "wood",
    ]);
  });
});
