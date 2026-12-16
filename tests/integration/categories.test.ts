import { eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { auditLog, category, model, user } from "@/server/db/schema";
import { seedCategories } from "@/server/db/seed";
import {
  ensureCategory,
  getCategoryBySlug,
  listCategories,
  mergeCategories,
} from "@/server/services/categories";
import { AppError } from "@/server/services/errors";
import type { Actor } from "@/server/services/types";
import { setupTestDb } from "./helpers/db";

const ctx = setupTestDb();

const admin: Actor = {
  userId: "admin1",
  role: "admin",
  apiKeyId: "key1",
  permission: "read+write",
  channel: "web",
};
const member: Actor = {
  userId: "user1",
  role: "user",
  apiKeyId: null,
  permission: "read+write",
  channel: "web",
};

async function code(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
  return null;
}

beforeAll(async () => {
  await seedCategories(ctx.db);
  await ctx.db.insert(user).values([
    { id: "admin1", name: "A", email: "a@example.test" },
    { id: "user1", name: "U", email: "u@example.test" },
  ]);
});

describe("ensureCategory", () => {
  it("returns the seeded Vehicle row for a padded lowercase name", async () => {
    const row = await ensureCategory(ctx.db, member, "  vehicle ");
    expect(row.name).toBe("Vehicle");
    expect(row.slug).toBe("vehicle");
    expect(await ctx.db.select().from(category)).toHaveLength(12);
  });

  it("creates a new category once and records the creator", async () => {
    const first = await ensureCategory(ctx.db, member, "Sci-Fi Props");
    const second = await ensureCategory(ctx.db, admin, "sci fi props");
    expect(first.slug).toBe("sci-fi-props");
    expect(first.createdBy).toBe("user1");
    expect(second.id).toBe(first.id);
  });

  it("rejects a name with no letters or digits", async () => {
    expect(await code(ensureCategory(ctx.db, member, "!!!"))).toBe(
      "invalid_input",
    );
  });
});

describe("getCategoryBySlug", () => {
  it("returns the category and throws not_found for an unknown slug", async () => {
    expect((await getCategoryBySlug(ctx.db, "animal")).name).toBe("Animal");
    expect(await code(getCategoryBySlug(ctx.db, "nope"))).toBe("not_found");
  });
});

describe("mergeCategories", () => {
  it("throws forbidden for a non-admin", async () => {
    const from = await getCategoryBySlug(ctx.db, "food");
    const into = await getCategoryBySlug(ctx.db, "nature");
    expect(await code(mergeCategories(ctx.db, member, from.id, into.id))).toBe(
      "forbidden",
    );
  });

  it("throws invalid_input when both ids are equal", async () => {
    const food = await getCategoryBySlug(ctx.db, "food");
    expect(await code(mergeCategories(ctx.db, admin, food.id, food.id))).toBe(
      "invalid_input",
    );
  });

  it("moves models, sets merged_into_id, hides the source from the list, and audits", async () => {
    const from = await ensureCategory(ctx.db, member, "Duplicate Cars");
    const into = await getCategoryBySlug(ctx.db, "vehicle");
    await ctx.db.insert(model).values({
      slug: "car-1",
      ownerId: "user1",
      title: "Car",
      categoryId: from.id,
      status: "ready",
      visibility: "public",
    });

    await mergeCategories(ctx.db, admin, from.id, into.id);

    const [moved] = await ctx.db
      .select()
      .from(model)
      .where(eq(model.slug, "car-1"));
    expect(moved.categoryId).toBe(into.id);
    const [source] = await ctx.db
      .select()
      .from(category)
      .where(eq(category.id, from.id));
    expect(source.mergedIntoId).toBe(into.id);
    const [log] = await ctx.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.targetId, from.id));
    expect(log).toMatchObject({
      actorUserId: "admin1",
      apiKeyId: "key1",
      action: "category.merge",
      targetType: "category",
    });

    const listed = await listCategories(ctx.db);
    expect(listed.find((c) => c.id === from.id)).toBeUndefined();
    expect(listed.find((c) => c.id === into.id)?.modelCount).toBe(1);
  });

  it("makes ensureCategory return the merge target for a merged slug", async () => {
    const row = await ensureCategory(ctx.db, member, "Duplicate Cars");
    expect(row.slug).toBe("vehicle");
  });

  it("throws not_found for an unknown id", async () => {
    const vehicle = await getCategoryBySlug(ctx.db, "vehicle");
    expect(
      await code(
        mergeCategories(
          ctx.db,
          admin,
          "00000000-0000-4000-8000-000000000000",
          vehicle.id,
        ),
      ),
    ).toBe("not_found");
  });

  it("never forms a cycle when two opposite merges run at once", async () => {
    const a = await ensureCategory(ctx.db, admin, "Race A");
    const b = await ensureCategory(ctx.db, admin, "Race B");
    const results = await Promise.allSettled([
      mergeCategories(ctx.db, admin, a.id, b.id),
      mergeCategories(ctx.db, admin, b.id, a.id),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rows = await ctx.db
      .select()
      .from(category)
      .where(inArray(category.id, [a.id, b.id]));
    expect(rows.filter((r) => r.mergedIntoId === null)).toHaveLength(1);
  });
});
