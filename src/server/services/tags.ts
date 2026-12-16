import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { model, modelTag, tag } from "../db/schema";
import { AppError } from "./errors";
import { toSlug } from "./slug";

export type Tag = typeof tag.$inferSelect;
export type TagWithCount = Tag & { modelCount: number };

const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 40;

export function normalizeTags(
  input: string[],
): { slug: string; name: string }[] {
  const bySlug = new Map<string, string>();
  for (const raw of input) {
    const name = raw.trim();
    if (!name) continue;
    if (name.length > MAX_TAG_LENGTH) {
      throw new AppError(
        "invalid_input",
        `A tag has at most ${MAX_TAG_LENGTH} characters`,
      );
    }
    const slug = toSlug(name);
    if (!bySlug.has(slug)) bySlug.set(slug, name);
  }
  if (bySlug.size > MAX_TAGS) {
    throw new AppError("invalid_input", `A model has at most ${MAX_TAGS} tags`);
  }
  return [...bySlug].map(([slug, name]) => ({ slug, name }));
}

export async function setModelTags(
  db: Db,
  modelId: string,
  tags: string[],
): Promise<void> {
  const normalized = normalizeTags(tags);
  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: model.id })
      .from(model)
      .where(eq(model.id, modelId))
      .for("update");
    if (!existing) throw new AppError("not_found", "Model not found");

    await tx.delete(modelTag).where(eq(modelTag.modelId, modelId));
    if (normalized.length > 0) {
      await tx
        .insert(tag)
        .values(normalized)
        .onConflictDoNothing({ target: tag.slug });
      const rows = await tx
        .select({ id: tag.id, slug: tag.slug })
        .from(tag)
        .where(
          inArray(
            tag.slug,
            normalized.map((t) => t.slug),
          ),
        );
      await tx
        .insert(modelTag)
        .values(rows.map((r) => ({ modelId, tagId: r.id })));
    }
    await tx
      .update(model)
      .set({ tagsText: normalized.map((t) => t.name).join(" ") })
      .where(eq(model.id, modelId));
  });
}

export async function listTags(
  db: Db,
  opts: { limit: number },
): Promise<TagWithCount[]> {
  const count = sql<number>`count(${model.id})::int`;
  return db
    .select({
      id: tag.id,
      slug: tag.slug,
      name: tag.name,
      modelCount: count,
    })
    .from(tag)
    .innerJoin(modelTag, eq(modelTag.tagId, tag.id))
    .innerJoin(
      model,
      and(
        eq(model.id, modelTag.modelId),
        eq(model.status, "ready"),
        eq(model.visibility, "public"),
        isNull(model.deletedAt),
      ),
    )
    .groupBy(tag.id)
    .orderBy(desc(count), tag.name)
    .limit(opts.limit);
}

/** Finds a tag that at least one public ready model uses. Any other tag is `not_found`. */
export async function getTagBySlug(db: Db, slug: string): Promise<Tag> {
  const [row] = await db
    .select({ id: tag.id, slug: tag.slug, name: tag.name })
    .from(tag)
    .innerJoin(modelTag, eq(modelTag.tagId, tag.id))
    .innerJoin(
      model,
      and(
        eq(model.id, modelTag.modelId),
        eq(model.status, "ready"),
        eq(model.visibility, "public"),
        isNull(model.deletedAt),
      ),
    )
    .where(eq(tag.slug, slug))
    .limit(1);
  if (!row) throw new AppError("not_found", "Tag not found");
  return row;
}
