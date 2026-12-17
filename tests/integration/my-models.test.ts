import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { model } from "@/server/db/schema";
import {
  createModel,
  deleteModel,
  listMyModels,
} from "@/server/services/models";
import { listMyModelsQuery } from "@/server/services/schemas";
import type { Actor } from "@/server/services/types";
import { createTestUser } from "./helpers/auth";
import { setupTestDb } from "./helpers/db";

const ctx = setupTestDb();

function actorOf(userId: string): Actor {
  return {
    userId,
    role: "user",
    apiKeyId: null,
    permission: "read+write",
    channel: "web",
  };
}

describe("listMyModels", () => {
  it("lists own models newest first, with unlisted and draft, without deleted or foreign ones", async () => {
    const me = actorOf((await createTestUser(ctx.db)).id);
    const other = actorOf((await createTestUser(ctx.db)).id);
    const first = await createModel(ctx.db, me, { title: "First" });
    const unlisted = await createModel(ctx.db, me, {
      title: "Second",
      visibility: "unlisted",
    });
    const gone = await createModel(ctx.db, me, { title: "Gone" });
    await createModel(ctx.db, other, { title: "Foreign" });
    await deleteModel(ctx.db, me, gone.id);
    await ctx.db
      .update(model)
      .set({ status: "hidden" })
      .where(eq(model.id, first.id));

    const { items: rows, nextCursor } = await listMyModels(ctx.db, me, {});
    expect(nextCursor).toBeNull();
    expect(rows.map((r) => r.title)).toEqual(["Second", "First"]);
    expect(rows[0]).toMatchObject({
      id: unlisted.id,
      slug: unlisted.slug,
      status: "draft",
      visibility: "unlisted",
    });
    expect(rows[1].status).toBe("hidden");
    expect(rows[0].updatedAt).toBeInstanceOf(Date);
  });

  it("caps the limit at 100 and applies a smaller limit", async () => {
    const me = actorOf((await createTestUser(ctx.db)).id);
    for (const title of ["A", "B", "C"]) {
      await createModel(ctx.db, me, { title });
    }
    const two = await listMyModels(ctx.db, me, { limit: 2 });
    expect(two.items).toHaveLength(2);
    expect(two.nextCursor).not.toBeNull();
    expect(
      (await listMyModels(ctx.db, me, { limit: 1000 })).items,
    ).toHaveLength(3);
  });

  it("pages with a cursor without repeats or gaps", async () => {
    const me = actorOf((await createTestUser(ctx.db)).id);
    for (const title of ["A", "B", "C"]) {
      await createModel(ctx.db, me, { title });
    }
    const first = await listMyModels(ctx.db, me, { limit: 2 });
    const second = await listMyModels(ctx.db, me, {
      limit: 2,
      cursor: first.nextCursor ?? undefined,
    });
    expect(second.nextCursor).toBeNull();
    expect([...first.items, ...second.items].map((r) => r.title)).toEqual([
      "C",
      "B",
      "A",
    ]);
  });

  it("filters by status and rejects a bad cursor", async () => {
    const me = actorOf((await createTestUser(ctx.db)).id);
    const bad = await createModel(ctx.db, me, { title: "Bad" });
    await createModel(ctx.db, me, { title: "Fine" });
    await ctx.db
      .update(model)
      .set({ status: "failed" })
      .where(eq(model.id, bad.id));
    const failed = await listMyModels(ctx.db, me, { status: "failed" });
    expect(failed.items.map((r) => r.title)).toEqual(["Bad"]);
    await expect(
      listMyModels(ctx.db, me, { cursor: "nope" }),
    ).rejects.toMatchObject({ code: "invalid_input" });
  });
});

describe("listMyModelsQuery", () => {
  it("defaults to 24 and allows at most 60 for the adapters", () => {
    expect(listMyModelsQuery.parse({}).limit).toBe(24);
    expect(listMyModelsQuery.parse({ limit: "60" }).limit).toBe(60);
    expect(listMyModelsQuery.safeParse({ limit: "61" }).success).toBe(false);
  });
});
