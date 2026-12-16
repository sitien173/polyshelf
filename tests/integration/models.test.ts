import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { auditLog, model, modelFile, modelMedia } from "@/server/db/schema";
import type { Enqueue } from "@/server/queue/boss";
import { AppError } from "@/server/services/errors";
import {
  createModel,
  deleteModel,
  getModel,
  listModels,
  setModelHidden,
  updateModel,
} from "@/server/services/models";
import { listModelsQuery } from "@/server/services/schemas";
import { toSlug } from "@/server/services/slug";
import { setModelTags } from "@/server/services/tags";
import type { Actor } from "@/server/services/types";
import { createTestUser } from "./helpers/auth";
import { setupTestDb } from "./helpers/db";

const ctx = setupTestDb();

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

function makeEnqueue() {
  return vi.fn<Enqueue>(async () => {});
}

const query = (input: Record<string, unknown> = {}) =>
  listModelsQuery.parse(input);

async function setup() {
  const owner = await createTestUser(ctx.db, { name: "Olive Owner" });
  const other = await createTestUser(ctx.db);
  const admin = await createTestUser(ctx.db, { role: "admin" });
  return {
    owner,
    ownerActor: actorOf(owner.id),
    otherActor: actorOf(other.id),
    adminActor: actorOf(admin.id, "admin"),
  };
}

describe("createModel", () => {
  it("creates a draft with only a title and no category", async () => {
    const { owner, ownerActor } = await setup();
    const created = await createModel(ctx.db, ownerActor, {
      title: "Cute Reindeer",
    });
    expect(created.status).toBe("draft");
    expect(created.category).toBeNull();
    expect(created.tags).toEqual([]);
    expect(created.visibility).toBe("public");
    expect(created.license).toBe("cc-by-4.0");
    expect(created.owner).toEqual({ id: owner.id, name: "Olive Owner" });
    expect(created.slug).toBe(
      `${toSlug("Cute Reindeer")}-${created.id.slice(0, 8)}`,
    );
  });

  it("stores category, tags, and optional fields", async () => {
    const { ownerActor } = await setup();
    const created = await createModel(ctx.db, ownerActor, {
      title: "Chair",
      description: "A chair",
      prompt: "make a chair",
      notes: "private",
      category: "Furniture",
      tags: ["Wood", "low poly"],
      license: "cc0",
      visibility: "unlisted",
    });
    expect(created.category?.slug).toBe("furniture");
    expect(created.tags.map((t) => t.slug).sort()).toEqual([
      "low-poly",
      "wood",
    ]);
    expect(created.notes).toBe("private");
    expect(created.license).toBe("cc0");
    expect(created.visibility).toBe("unlisted");
  });

  it("rejects a read-only actor", async () => {
    const { owner } = await setup();
    const readOnly = actorOf(owner.id, "user", "read");
    expect(await code(createModel(ctx.db, readOnly, { title: "x" }))).toBe(
      "forbidden",
    );
  });

  it("rejects a category name longer than 80 characters", async () => {
    const { ownerActor } = await setup();
    expect(
      await code(
        createModel(ctx.db, ownerActor, {
          title: "x",
          category: "c".repeat(81),
        }),
      ),
    ).toBe("invalid_input");
  });
});

describe("updateModel and deleteModel", () => {
  it("lets the owner edit, and blocks another user", async () => {
    const { ownerActor, otherActor } = await setup();
    const created = await createModel(ctx.db, ownerActor, { title: "Old" });
    const enqueue = makeEnqueue();
    const updated = await updateModel(
      ctx.db,
      ownerActor,
      created.id,
      { title: "New", category: "Props" },
      { enqueue },
    );
    expect(updated.title).toBe("New");
    expect(updated.category?.name).toBe("Props");
    expect(updated.slug).toBe(created.slug);
    const cleared = await updateModel(
      ctx.db,
      ownerActor,
      created.id,
      { category: null },
      { enqueue },
    );
    expect(cleared.category).toBeNull();

    expect(
      await code(
        updateModel(
          ctx.db,
          otherActor,
          created.id,
          { title: "Hack" },
          { enqueue },
        ),
      ),
    ).toBe("forbidden");
    expect(await code(deleteModel(ctx.db, otherActor, created.id))).toBe(
      "forbidden",
    );
  });

  it("lets an admin edit and delete", async () => {
    const { ownerActor, adminActor } = await setup();
    const created = await createModel(ctx.db, ownerActor, { title: "Mine" });
    const updated = await updateModel(
      ctx.db,
      adminActor,
      created.slug,
      { description: "by admin" },
      { enqueue: makeEnqueue() },
    );
    expect(updated.description).toBe("by admin");
    await deleteModel(ctx.db, adminActor, created.id);
    const [row] = await ctx.db
      .select()
      .from(model)
      .where(eq(model.id, created.id));
    expect(row.deletedAt).not.toBeNull();
  });

  it("enqueues embed-model only when title, description, tags, or prompt change", async () => {
    const { ownerActor } = await setup();
    const created = await createModel(ctx.db, ownerActor, {
      title: "Base",
      tags: ["a", "b"],
    });
    const enqueue = makeEnqueue();
    const run = (input: Parameters<typeof updateModel>[3]) =>
      updateModel(ctx.db, ownerActor, created.id, input, { enqueue });

    await run({ notes: "secret notes" });
    await run({ license: "cc0", visibility: "unlisted" });
    await run({ title: "Base" });
    await run({ tags: ["B", "a"] });
    expect(enqueue).not.toHaveBeenCalled();

    await run({ title: "Changed" });
    await run({ description: "d" });
    await run({ prompt: "p" });
    await run({ tags: ["a", "c"] });
    expect(enqueue).toHaveBeenCalledTimes(4);
    for (const call of enqueue.mock.calls) {
      expect(call).toEqual([
        "embed-model",
        { modelId: created.id },
        { singletonKey: created.id },
      ]);
    }
  });

  it("never puts notes in the enqueued payload", async () => {
    const { ownerActor } = await setup();
    const created = await createModel(ctx.db, ownerActor, { title: "T" });
    const enqueue = makeEnqueue();
    await updateModel(
      ctx.db,
      ownerActor,
      created.id,
      { title: "T2", notes: "do not leak" },
      { enqueue },
    );
    expect(JSON.stringify(enqueue.mock.calls)).not.toContain("do not leak");
  });

  it("soft-deletes: hidden from others, visible to the owner", async () => {
    const { ownerActor, otherActor } = await setup();
    const created = await createModel(ctx.db, ownerActor, { title: "Gone" });
    await ctx.db
      .update(model)
      .set({ status: "ready" })
      .where(eq(model.id, created.id));
    await deleteModel(ctx.db, ownerActor, created.id);
    expect(await code(getModel(ctx.db, null, created.id))).toBe("not_found");
    expect(await code(getModel(ctx.db, otherActor, created.id))).toBe(
      "not_found",
    );
    expect((await getModel(ctx.db, ownerActor, created.id)).deletedAt).not.toBe(
      null,
    );
    expect(
      await code(
        updateModel(
          ctx.db,
          ownerActor,
          created.id,
          { title: "Again" },
          { enqueue: makeEnqueue() },
        ),
      ),
    ).toBe("not_found");
  });

  it("writes audit rows", async () => {
    const { ownerActor } = await setup();
    const created = await createModel(ctx.db, ownerActor, { title: "Audit" });
    await deleteModel(ctx.db, ownerActor, created.id);
    const rows = await ctx.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.targetId, created.id));
    expect(rows.map((r) => r.action).sort()).toEqual([
      "model.create",
      "model.delete",
    ]);
  });
});

describe("setModelTags locking", () => {
  it("survives concurrent calls for one model", async () => {
    const { ownerActor } = await setup();
    const created = await createModel(ctx.db, ownerActor, { title: "Race" });
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () =>
        setModelTags(ctx.db, created.id, ["x", "y", "z"]),
      ),
    );
    expect(results.filter((r) => r.status === "rejected")).toEqual([]);
    expect((await getModel(ctx.db, ownerActor, created.id)).tags).toHaveLength(
      3,
    );
  });
});

describe("getModel", () => {
  it("hides non-ready models from other viewers and shows them to owner and admin", async () => {
    const { ownerActor, otherActor, adminActor } = await setup();
    const created = await createModel(ctx.db, ownerActor, { title: "Draft" });
    expect(await code(getModel(ctx.db, null, created.slug))).toBe("not_found");
    expect(await code(getModel(ctx.db, otherActor, created.slug))).toBe(
      "not_found",
    );
    expect((await getModel(ctx.db, ownerActor, created.slug)).id).toBe(
      created.id,
    );
    expect((await getModel(ctx.db, adminActor, created.id)).id).toBe(
      created.id,
    );
  });

  it("shows an unlisted ready model by direct link", async () => {
    const { ownerActor } = await setup();
    const created = await createModel(ctx.db, ownerActor, {
      title: "Link only",
      visibility: "unlisted",
    });
    await ctx.db
      .update(model)
      .set({ status: "ready" })
      .where(eq(model.id, created.id));
    expect((await getModel(ctx.db, null, created.slug)).id).toBe(created.id);
  });

  it("returns presigned image URLs for ready media only", async () => {
    const { ownerActor } = await setup();
    const created = await createModel(ctx.db, ownerActor, { title: "Media" });
    await ctx.db
      .update(model)
      .set({ status: "ready" })
      .where(eq(model.id, created.id));
    const [ready] = await ctx.db
      .insert(modelMedia)
      .values({
        modelId: created.id,
        role: "thumbnail",
        storageKey: `models/${created.id}/thumb.webp`,
        status: "ready",
      })
      .returning();
    await ctx.db.insert(modelMedia).values({
      modelId: created.id,
      role: "gallery",
      storageKey: `staging/${created.id}/x/pending.png`,
      status: "pending",
    });
    await ctx.db
      .update(model)
      .set({ thumbnailMediaId: ready.id })
      .where(eq(model.id, created.id));

    const anonymous = await getModel(ctx.db, null, created.id);
    expect(anonymous.media).toHaveLength(1);
    const url = new URL(anonymous.media[0].url as string);
    expect(url.origin).toBe(process.env.S3_PUBLIC_ENDPOINT);
    expect(url.pathname).toContain(`/models/${created.id}/thumb.webp`);
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(anonymous.thumbnailUrl).toBe(anonymous.media[0].url);

    const asOwner = await getModel(ctx.db, ownerActor, created.id);
    expect(asOwner.media).toHaveLength(2);
    expect(asOwner.media.find((m) => m.status === "pending")?.url).toBeNull();
  });

  it("lists only ready files to other viewers", async () => {
    const { ownerActor } = await setup();
    const created = await createModel(ctx.db, ownerActor, { title: "Files" });
    await ctx.db
      .update(model)
      .set({ status: "ready" })
      .where(eq(model.id, created.id));
    await ctx.db.insert(modelFile).values([
      { modelId: created.id, kind: "glb", storageKey: "k1", status: "ready" },
      { modelId: created.id, kind: "obj", storageKey: "k2", status: "pending" },
    ]);
    expect((await getModel(ctx.db, null, created.id)).files).toHaveLength(1);
    expect((await getModel(ctx.db, ownerActor, created.id)).files).toHaveLength(
      2,
    );
  });
});

describe("listModels", () => {
  it("excludes draft, hidden, unlisted, and deleted models for an anonymous viewer", async () => {
    const { ownerActor } = await setup();
    const mk = async (
      title: string,
      patch: Partial<typeof model.$inferInsert>,
    ) => {
      const created = await createModel(ctx.db, ownerActor, { title });
      if (Object.keys(patch).length > 0) {
        await ctx.db.update(model).set(patch).where(eq(model.id, created.id));
      }
      return created.id;
    };
    const listed = await mk("Listed", { status: "ready" });
    const draft = await mk("Draft", {});
    const hidden = await mk("Hidden", { status: "hidden" });
    const unlisted = await mk("Unlisted", {
      status: "ready",
      visibility: "unlisted",
    });
    const deleted = await mk("Deleted", {
      status: "ready",
      deletedAt: new Date(),
    });

    const page = await listModels(
      ctx.db,
      null,
      query({ owner: ownerActor.userId }),
    );
    const ids = page.items.map((i) => i.id);
    expect(ids).toEqual([listed]);
    for (const id of [draft, hidden, unlisted, deleted]) {
      expect(ids).not.toContain(id);
    }
  });

  it("shows an owner all own non-deleted models with owner me", async () => {
    const { ownerActor, otherActor } = await setup();
    const a = await createModel(ctx.db, ownerActor, { title: "A" });
    const b = await createModel(ctx.db, ownerActor, {
      title: "B",
      visibility: "unlisted",
    });
    const c = await createModel(ctx.db, ownerActor, { title: "C" });
    await deleteModel(ctx.db, ownerActor, c.id);

    const mine = await listModels(ctx.db, ownerActor, query({ owner: "me" }));
    expect(mine.items.map((i) => i.id).sort()).toEqual([a.id, b.id].sort());

    const theirs = await listModels(
      ctx.db,
      otherActor,
      query({ owner: ownerActor.userId }),
    );
    expect(theirs.items).toEqual([]);
    expect(await code(listModels(ctx.db, null, query({ owner: "me" })))).toBe(
      "unauthorized",
    );
  });

  it("shows an admin another user's ready public and hidden models only", async () => {
    const { owner, ownerActor, adminActor } = await setup();
    const mk = async (
      title: string,
      patch: Partial<typeof model.$inferInsert>,
    ) => {
      const created = await createModel(ctx.db, ownerActor, { title });
      if (Object.keys(patch).length > 0) {
        await ctx.db.update(model).set(patch).where(eq(model.id, created.id));
      }
      return created.id;
    };
    const listed = await mk("Listed", { status: "ready" });
    const hidden = await mk("Hidden", { status: "hidden" });
    const draft = await mk("Draft", {});
    const unlisted = await mk("Unlisted", {
      status: "ready",
      visibility: "unlisted",
    });
    const deleted = await mk("Deleted", {
      status: "ready",
      deletedAt: new Date(),
    });

    const page = await listModels(
      ctx.db,
      adminActor,
      query({ owner: owner.id }),
    );
    const ids = page.items.map((i) => i.id);
    expect(ids.sort()).toEqual([listed, hidden].sort());
    for (const id of [draft, unlisted, deleted]) {
      expect(ids).not.toContain(id);
    }
  });

  it("filters by category and tag and sorts by downloads", async () => {
    const { ownerActor } = await setup();
    const mk = async (
      title: string,
      extra: { category?: string; tags?: string[] },
      downloads: number,
    ) => {
      const created = await createModel(ctx.db, ownerActor, {
        title,
        ...extra,
      });
      await ctx.db
        .update(model)
        .set({ status: "ready", downloadCount: downloads })
        .where(eq(model.id, created.id));
      return created.id;
    };
    const low = await mk("Low", { category: "Cars", tags: ["red"] }, 1);
    const high = await mk("High", { category: "Cars", tags: ["red"] }, 9);
    await mk("Other", { category: "Boats", tags: ["blue"] }, 50);
    const owner = ownerActor.userId;

    const cars = await listModels(
      ctx.db,
      null,
      query({ owner, category: "cars", sort: "downloads" }),
    );
    expect(cars.items.map((i) => i.id)).toEqual([high, low]);
    expect(cars.items[0].category).toEqual({ slug: "cars", name: "Cars" });
    expect(cars.items[0].ownerName).toBe("Olive Owner");

    const red = await listModels(ctx.db, null, query({ owner, tag: "Red" }));
    expect(red.items.map((i) => i.id).sort()).toEqual([high, low].sort());

    const none = await listModels(
      ctx.db,
      null,
      query({ owner, category: "missing" }),
    );
    expect(none.items).toEqual([]);
  });

  it("pages with a cursor without gaps or repeats", async () => {
    const { ownerActor } = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const created = await createModel(ctx.db, ownerActor, {
        title: `Page ${i}`,
      });
      await ctx.db
        .update(model)
        .set({ status: "ready", downloadCount: i % 2 })
        .where(eq(model.id, created.id));
      ids.push(created.id);
    }
    const owner = ownerActor.userId;
    for (const sort of ["newest", "downloads"] as const) {
      const seen: string[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const page = await listModels(
          ctx.db,
          null,
          query({ owner, sort, limit: 2, cursor }),
        );
        seen.push(...page.items.map((i) => i.id));
        cursor = page.nextCursor ?? undefined;
        pages++;
      } while (cursor);
      expect(pages).toBe(3);
      expect([...seen].sort()).toEqual([...ids].sort());
      expect(new Set(seen).size).toBe(5);
    }
    expect(
      await code(
        listModels(ctx.db, null, query({ owner, cursor: "not-a-cursor" })),
      ),
    ).toBe("invalid_input");
  });
});

describe("setModelHidden", () => {
  it("lets only an admin hide and unhide", async () => {
    const { ownerActor, adminActor } = await setup();
    const created = await createModel(ctx.db, ownerActor, { title: "Hide me" });
    await ctx.db
      .update(model)
      .set({ status: "ready" })
      .where(eq(model.id, created.id));
    await ctx.db.insert(modelFile).values({
      modelId: created.id,
      kind: "glb",
      storageKey: "k",
      status: "ready",
    });

    expect(
      await code(setModelHidden(ctx.db, ownerActor, created.id, true)),
    ).toBe("forbidden");
    await setModelHidden(ctx.db, adminActor, created.id, true);
    expect(await code(getModel(ctx.db, null, created.id))).toBe("not_found");
    expect((await getModel(ctx.db, ownerActor, created.id)).status).toBe(
      "hidden",
    );
    await setModelHidden(ctx.db, adminActor, created.id, false);
    expect((await getModel(ctx.db, null, created.id)).status).toBe("ready");
  });
});
