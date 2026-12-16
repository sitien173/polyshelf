import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { category, model, modelRequest } from "../db/schema";
import { audit } from "./audit";
import { AppError } from "./errors";
import { toSlug } from "./slug";
import type { Actor } from "./types";

export type Category = typeof category.$inferSelect;
export type CategoryWithCount = Category & { modelCount: number };

const MAX_CATEGORY_LENGTH = 80;

export async function ensureCategory(
  db: Db,
  actor: Actor,
  name: string,
): Promise<Category> {
  const trimmed = name.trim();
  if (trimmed.length > MAX_CATEGORY_LENGTH) {
    throw new AppError(
      "invalid_input",
      `A category name has at most ${MAX_CATEGORY_LENGTH} characters`,
    );
  }
  const slug = toSlug(trimmed);
  await db
    .insert(category)
    .values({ slug, name: trimmed, createdBy: actor.userId })
    .onConflictDoNothing({ target: category.slug });
  const [row] = await db.select().from(category).where(eq(category.slug, slug));
  if (row.mergedIntoId) {
    const [target] = await db
      .select()
      .from(category)
      .where(eq(category.id, row.mergedIntoId));
    if (target) return target;
  }
  return row;
}

export async function listCategories(db: Db): Promise<CategoryWithCount[]> {
  const rows = await db
    .select({
      id: category.id,
      slug: category.slug,
      name: category.name,
      createdBy: category.createdBy,
      mergedIntoId: category.mergedIntoId,
      createdAt: category.createdAt,
      modelCount: sql<number>`count(${model.id})::int`,
    })
    .from(category)
    .leftJoin(
      model,
      and(
        eq(model.categoryId, category.id),
        eq(model.status, "ready"),
        eq(model.visibility, "public"),
        isNull(model.deletedAt),
      ),
    )
    .where(isNull(category.mergedIntoId))
    .groupBy(category.id)
    .orderBy(category.name);
  return rows;
}

export async function getCategoryBySlug(
  db: Db,
  slug: string,
): Promise<Category> {
  const [row] = await db.select().from(category).where(eq(category.slug, slug));
  if (!row) throw new AppError("not_found", "Category not found");
  return row;
}

export async function mergeCategories(
  db: Db,
  actor: Actor,
  fromId: string,
  intoId: string,
): Promise<void> {
  if (actor.role !== "admin") {
    throw new AppError("forbidden", "Only an admin can merge categories");
  }
  if (fromId === intoId) {
    throw new AppError("invalid_input", "Cannot merge a category into itself");
  }
  await db.transaction(async (tx) => {
    // Lock both rows in id order so that two opposite merges cannot form a cycle.
    const locked = await tx
      .select()
      .from(category)
      .where(inArray(category.id, [fromId, intoId]))
      .orderBy(category.id)
      .for("update");
    const from = locked.find((c) => c.id === fromId);
    const into = locked.find((c) => c.id === intoId);
    if (!from || !into) throw new AppError("not_found", "Category not found");
    if (into.mergedIntoId) {
      throw new AppError("conflict", "Target category is already merged");
    }
    await tx
      .update(model)
      .set({ categoryId: intoId })
      .where(eq(model.categoryId, fromId));
    await tx
      .update(modelRequest)
      .set({ categoryId: intoId })
      .where(eq(modelRequest.categoryId, fromId));
    await tx
      .update(category)
      .set({ mergedIntoId: intoId })
      .where(eq(category.mergedIntoId, fromId));
    await tx
      .update(category)
      .set({ mergedIntoId: intoId })
      .where(eq(category.id, fromId));
    await audit(tx, actor, "category.merge", "category", fromId);
  });
}
