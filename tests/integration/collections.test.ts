import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { model, modelFile } from "@/server/db/schema";
import {
  addCollectionModels,
  createCollection,
  deleteCollection,
  getCollection,
  listCollectionsForModel,
  listMyCollections,
  removeCollectionModels,
  updateCollection,
} from "@/server/services/collections";
import { AppError } from "@/server/services/errors";
import {
  createModel,
  deleteModel,
  setModelHidden,
} from "@/server/services/models";
import type { Actor } from "@/server/services/types";
import { createTestUser } from "./helpers/auth";
import { setupTestDb } from "./helpers/db";
import { createTestStorage } from "./helpers/storage";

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

async function setup() {
  const owner = await createTestUser(ctx.db, { name: "Olive Owner" });
  const other = await createTestUser(ctx.db, { name: "Otto Other" });
  const admin = await createTestUser(ctx.db, { role: "admin" });
  return {
    owner,
    ownerActor: actorOf(owner.id),
    readOnlyActor: actorOf(owner.id, "user", "read"),
    otherActor: actorOf(other.id),
    adminActor: actorOf(admin.id, "admin"),
  };
}

/** Creates a model and sets its status directly, so no upload is needed. */
async function makeModel(
  actor: Actor,
  title: string,
  over: Partial<typeof model.$inferInsert> = {},
) {
  const created = await createModel(ctx.db, actor, { title });
  await ctx.db
    .update(model)
    .set({ status: "ready", ...over })
    .where(eq(model.id, created.id));
  return created;
}

const titles = (c: { members: { title: string }[] }) =>
  c.members.map((m) => m.title);

async function itemRows(collectionId: string) {
  const { rows } = await ctx.db.execute<{ model_id: string }>(
    `select model_id from collection_item where collection_id = '${collectionId}'`,
  );
  return rows;
}

async function auditCount(collectionId: string) {
  const { rows } = await ctx.db.execute<{ n: string }>(
    `select count(*) as n from audit_log where target_type = 'collection' and target_id = '${collectionId}'`,
  );
  return Number(rows[0].n);
}

const get = (viewer: Actor | null, id: string, query = {}) =>
  getCollection(ctx.db, storage, viewer, id, query);

describe("collection visibility", () => {
  it("hides a private collection from another user and a visitor", async () => {
    const { ownerActor, otherActor, adminActor } = await setup();
    const c = await createCollection(ctx.db, ownerActor, {
      name: "Secret",
      visibility: "private",
    });
    expect(await code(get(otherActor, c.id))).toBe("not_found");
    expect(await code(get(null, c.id))).toBe("not_found");
    expect((await get(ownerActor, c.id)).id).toBe(c.id);
    expect((await get(adminActor, c.id)).id).toBe(c.id);
  });

  it("shows an unlisted and a public collection to anyone with the id", async () => {
    const { ownerActor, otherActor } = await setup();
    const unlisted = await createCollection(ctx.db, ownerActor, {
      name: "Link only",
      visibility: "unlisted",
    });
    const open = await createCollection(ctx.db, ownerActor, {
      name: "Open",
      visibility: "public",
    });
    for (const c of [unlisted, open]) {
      expect((await get(null, c.id)).name).toBe(c.name);
      expect((await get(otherActor, c.id)).owner.name).toBe("Olive Owner");
    }
  });

  it("answers not_found for an id that is not a UUID", async () => {
    expect(await code(get(null, "not-a-uuid"))).toBe("not_found");
  });
});

describe("collection members", () => {
  it("hides a hidden model from other viewers and returns it after an unhide", async () => {
    const { ownerActor, otherActor, adminActor } = await setup();
    const a = await makeModel(ownerActor, "Alpha");
    const b = await makeModel(ownerActor, "Beta");
    const c = await createCollection(ctx.db, ownerActor, {
      name: "Shelf",
      visibility: "public",
    });
    await addCollectionModels(ctx.db, ownerActor, c.id, [a.id, b.id]);
    // An unhide restores `ready` only when the model has a ready GLB.
    await ctx.db.insert(modelFile).values({
      modelId: a.id,
      kind: "glb",
      storageKey: `models/${a.id}/file.glb`,
      status: "ready",
    });
    await setModelHidden(ctx.db, adminActor, a.id, true);
    expect(titles(await get(otherActor, c.id))).toEqual(["Beta"]);
    expect(titles(await get(null, c.id))).toEqual(["Beta"]);
    expect(await itemRows(c.id)).toHaveLength(2);
    await setModelHidden(ctx.db, adminActor, a.id, false);
    expect(titles(await get(otherActor, c.id)).sort()).toEqual([
      "Alpha",
      "Beta",
    ]);
  });

  it("hides a deleted model and an unready model from other viewers", async () => {
    const { ownerActor, otherActor } = await setup();
    const gone = await makeModel(ownerActor, "Gone");
    const stays = await makeModel(ownerActor, "Stays");
    const c = await createCollection(ctx.db, ownerActor, {
      name: "Mixed",
      visibility: "public",
    });
    await addCollectionModels(ctx.db, ownerActor, c.id, [gone.id, stays.id]);
    await deleteModel(ctx.db, ownerActor, gone.id);
    expect(titles(await get(otherActor, c.id))).toEqual(["Stays"]);
    expect(titles(await get(ownerActor, c.id))).toEqual(["Stays"]);
  });

  it("hides a member whose model changes to a non-ready status", async () => {
    const { ownerActor, otherActor } = await setup();
    const a = await makeModel(ownerActor, "Ready");
    const b = await makeModel(ownerActor, "Reprocessing");
    const c = await createCollection(ctx.db, ownerActor, {
      name: "Status",
      visibility: "public",
      models: [a.id, b.id],
    });
    await ctx.db
      .update(model)
      .set({ status: "processing" })
      .where(eq(model.id, b.id));
    expect(titles(await get(otherActor, c.id))).toEqual(["Ready"]);
    expect(titles(await get(null, c.id))).toEqual(["Ready"]);
    expect(await itemRows(c.id)).toHaveLength(2);
  });

  it("lets the model owner see an own hidden model in a collection of another user", async () => {
    const { ownerActor, otherActor, adminActor } = await setup();
    const mine = await makeModel(ownerActor, "Mine");
    const c = await createCollection(ctx.db, otherActor, {
      name: "Saved",
      visibility: "public",
    });
    await addCollectionModels(ctx.db, otherActor, c.id, [mine.id]);
    await setModelHidden(ctx.db, adminActor, mine.id, true);
    expect(titles(await get(ownerActor, c.id))).toEqual(["Mine"]);
    expect(titles(await get(otherActor, c.id))).toEqual([]);
  });

  it("saves the model of another user and refuses a model the user cannot see", async () => {
    const { ownerActor, otherActor, adminActor } = await setup();
    const theirs = await makeModel(otherActor, "Theirs");
    const draft = await makeModel(otherActor, "Draft", { status: "draft" });
    const hidden = await makeModel(otherActor, "Hidden");
    await setModelHidden(ctx.db, adminActor, hidden.id, true);
    const c = await createCollection(ctx.db, ownerActor, { name: "Saved" });
    const saved = await addCollectionModels(ctx.db, ownerActor, c.id, [
      theirs.slug,
    ]);
    expect(titles(saved)).toEqual(["Theirs"]);
    const unlisted = await makeModel(otherActor, "Unlisted", {
      visibility: "unlisted",
    });
    for (const m of [draft, hidden, unlisted]) {
      expect(
        await code(addCollectionModels(ctx.db, ownerActor, c.id, [m.id])),
      ).toBe("not_found");
    }
    expect(await itemRows(c.id)).toHaveLength(1);
  });

  it("adds a model twice as a no-op and keeps one row", async () => {
    const { ownerActor } = await setup();
    const a = await makeModel(ownerActor, "Twice");
    const c = await createCollection(ctx.db, ownerActor, { name: "Dupes" });
    await addCollectionModels(ctx.db, ownerActor, c.id, [a.id]);
    const again = await addCollectionModels(ctx.db, ownerActor, c.id, [
      a.id,
      a.slug,
    ]);
    expect(titles(again)).toEqual(["Twice"]);
    expect(await itemRows(c.id)).toHaveLength(1);
  });

  it("leaves updatedAt and the audit log alone on a no-op add", async () => {
    const { ownerActor } = await setup();
    const a = await makeModel(ownerActor, "Quiet");
    const c = await createCollection(ctx.db, ownerActor, {
      name: "Quiet",
      models: [a.id],
    });
    const before = await get(ownerActor, c.id);
    const auditBefore = await auditCount(c.id);
    await addCollectionModels(ctx.db, ownerActor, c.id, [a.id]);
    const after = await get(ownerActor, c.id);
    expect(after.updatedAt).toEqual(before.updatedAt);
    expect(await auditCount(c.id)).toBe(auditBefore);
  });

  it("matches an uppercase UUID and keeps one row", async () => {
    const { ownerActor } = await setup();
    const a = await makeModel(ownerActor, "Upper");
    const c = await createCollection(ctx.db, ownerActor, { name: "Upper" });
    const added = await addCollectionModels(ctx.db, ownerActor, c.id, [
      a.id.toUpperCase(),
      a.id,
    ]);
    expect(titles(added)).toEqual(["Upper"]);
    expect(await itemRows(c.id)).toHaveLength(1);
    const removed = await removeCollectionModels(ctx.db, ownerActor, c.id, [
      a.id.toUpperCase(),
    ]);
    expect(removed.members).toEqual([]);
  });

  it("removes members and ignores a model that is not a member", async () => {
    const { ownerActor } = await setup();
    const a = await makeModel(ownerActor, "A");
    const b = await makeModel(ownerActor, "B");
    const c = await createCollection(ctx.db, ownerActor, {
      name: "Trim",
      models: [a.id, b.id],
    });
    const after = await removeCollectionModels(ctx.db, ownerActor, c.id, [
      a.id,
    ]);
    expect(titles(after)).toEqual(["B"]);
    await removeCollectionModels(ctx.db, ownerActor, c.id, [a.id]);
    expect(await itemRows(c.id)).toHaveLength(1);
  });

  it("pages the members with a cursor", async () => {
    const { ownerActor } = await setup();
    const ms = [
      await makeModel(ownerActor, "P1"),
      await makeModel(ownerActor, "P2"),
      await makeModel(ownerActor, "P3"),
    ];
    const c = await createCollection(ctx.db, ownerActor, { name: "Pages" });
    for (const m of ms)
      await addCollectionModels(ctx.db, ownerActor, c.id, [m.id]);
    const first = await get(ownerActor, c.id, { limit: 2 });
    expect(first.members).toHaveLength(2);
    expect(first.nextCursor).toBeTruthy();
    const second = await get(ownerActor, c.id, {
      limit: 2,
      cursor: first.nextCursor ?? undefined,
    });
    expect(second.members).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    const seen = [...first.members, ...second.members].map((m) => m.id);
    expect(new Set(seen).size).toBe(3);
  });
});

describe("collection ownership", () => {
  it("lets only the owner or an admin change a collection", async () => {
    const { ownerActor, otherActor, adminActor } = await setup();
    const m = await makeModel(ownerActor, "Guarded");
    const c = await createCollection(ctx.db, ownerActor, {
      name: "Guarded",
      visibility: "public",
    });
    expect(
      await code(addCollectionModels(ctx.db, otherActor, c.id, [m.id])),
    ).toBe("forbidden");
    expect(
      await code(removeCollectionModels(ctx.db, otherActor, c.id, [m.id])),
    ).toBe("forbidden");
    expect(
      await code(updateCollection(ctx.db, otherActor, c.id, { name: "x" })),
    ).toBe("forbidden");
    expect(await code(deleteCollection(ctx.db, otherActor, c.id))).toBe(
      "forbidden",
    );
    const added = await addCollectionModels(ctx.db, adminActor, c.id, [m.id]);
    expect(titles(added)).toEqual(["Guarded"]);
  });

  it("answers not_found, not forbidden, when another user writes to a private collection", async () => {
    const { ownerActor, otherActor } = await setup();
    const m = await makeModel(ownerActor, "Probe");
    const c = await createCollection(ctx.db, ownerActor, {
      name: "Hidden",
      visibility: "private",
    });
    expect(
      await code(addCollectionModels(ctx.db, otherActor, c.id, [m.id])),
    ).toBe("not_found");
    expect(await code(deleteCollection(ctx.db, otherActor, c.id))).toBe(
      "not_found",
    );
  });

  it("rejects every write for a read-only key", async () => {
    const { ownerActor, readOnlyActor } = await setup();
    const m = await makeModel(ownerActor, "RO");
    const c = await createCollection(ctx.db, ownerActor, { name: "RO" });
    expect(
      await code(createCollection(ctx.db, readOnlyActor, { name: "No" })),
    ).toBe("forbidden");
    expect(
      await code(updateCollection(ctx.db, readOnlyActor, c.id, { name: "x" })),
    ).toBe("forbidden");
    expect(await code(deleteCollection(ctx.db, readOnlyActor, c.id))).toBe(
      "forbidden",
    );
    expect(
      await code(addCollectionModels(ctx.db, readOnlyActor, c.id, [m.id])),
    ).toBe("forbidden");
    expect(
      await code(removeCollectionModels(ctx.db, readOnlyActor, c.id, [m.id])),
    ).toBe("forbidden");
    expect((await get(readOnlyActor, c.id)).id).toBe(c.id);
  });

  it("updates the fields", async () => {
    const { ownerActor } = await setup();
    const c = await createCollection(ctx.db, ownerActor, { name: "Old" });
    const updated = await updateCollection(ctx.db, ownerActor, c.id, {
      name: "New",
      description: "Text",
      visibility: "unlisted",
    });
    expect(updated).toMatchObject({
      name: "New",
      description: "Text",
      visibility: "unlisted",
    });
  });

  it("rejects an empty update without a write or an audit entry", async () => {
    const { ownerActor } = await setup();
    const c = await createCollection(ctx.db, ownerActor, { name: "Empty" });
    const auditBefore = await auditCount(c.id);
    expect(await code(updateCollection(ctx.db, ownerActor, c.id, {}))).toBe(
      "invalid_input",
    );
    expect((await get(ownerActor, c.id)).updatedAt).toEqual(c.updatedAt);
    expect(await auditCount(c.id)).toBe(auditBefore);
  });

  it("counts only defined fields in the empty-update guard", async () => {
    const { ownerActor } = await setup();
    const c = await createCollection(ctx.db, ownerActor, { name: "Guard" });
    const auditBefore = await auditCount(c.id);
    const input = { name: undefined, extra: "x" } as never;
    expect(await code(updateCollection(ctx.db, ownerActor, c.id, input))).toBe(
      "invalid_input",
    );
    expect(await auditCount(c.id)).toBe(auditBefore);
  });

  it("deletes a collection for good and removes its items", async () => {
    const { ownerActor } = await setup();
    const m = await makeModel(ownerActor, "Kept");
    const c = await createCollection(ctx.db, ownerActor, {
      name: "Temp",
      models: [m.id],
    });
    await deleteCollection(ctx.db, ownerActor, c.id);
    expect(await code(get(ownerActor, c.id))).toBe("not_found");
    expect(await itemRows(c.id)).toHaveLength(0);
    expect(
      (await ctx.db.select().from(model).where(eq(model.id, m.id)))[0],
    ).toBeTruthy();
  });
});

describe("collection lists", () => {
  it("lists only the own collections, including private ones", async () => {
    const { ownerActor, otherActor } = await setup();
    const priv = await createCollection(ctx.db, ownerActor, {
      name: "Mine private",
      visibility: "private",
    });
    const theirs = await createCollection(ctx.db, otherActor, {
      name: "Theirs",
      visibility: "public",
    });
    const mine = await listMyCollections(ctx.db, ownerActor, {});
    const ids = mine.items.map((i) => i.id);
    expect(ids).toContain(priv.id);
    expect(ids).not.toContain(theirs.id);
  });

  it("counts only the members that the viewer sees", async () => {
    const { ownerActor, adminActor } = await setup();
    const a = await makeModel(ownerActor, "Count A");
    const b = await makeModel(ownerActor, "Count B");
    const c = await createCollection(ctx.db, ownerActor, {
      name: "Count",
      models: [a.id, b.id],
    });
    const other = await createCollection(ctx.db, adminActor, {
      name: "Saved by admin",
      models: [a.id],
    });
    await setModelHidden(ctx.db, adminActor, a.id, true);
    const mine = await listMyCollections(ctx.db, ownerActor, {});
    expect(mine.items.find((i) => i.id === c.id)?.itemCount).toBe(2);
    const admins = await listMyCollections(ctx.db, adminActor, {});
    expect(admins.items.find((i) => i.id === other.id)?.itemCount).toBe(1);
  });

  it("pages the list with a cursor", async () => {
    const { ownerActor } = await setup();
    for (const name of ["L1", "L2", "L3"]) {
      await createCollection(ctx.db, ownerActor, { name });
    }
    const first = await listMyCollections(ctx.db, ownerActor, { limit: 2 });
    expect(first.items).toHaveLength(2);
    const second = await listMyCollections(ctx.db, ownerActor, {
      limit: 2,
      cursor: first.nextCursor ?? undefined,
    });
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
  });

  it("flags contains false for a hidden model of another owner and keeps the row", async () => {
    const { ownerActor, otherActor, adminActor } = await setup();
    const theirs = await makeModel(otherActor, "Theirs hidden");
    const c = await createCollection(ctx.db, ownerActor, {
      name: "Saved hidden",
      models: [theirs.id],
    });
    expect(
      await listCollectionsForModel(ctx.db, ownerActor, theirs.id),
    ).toEqual([{ id: c.id, name: "Saved hidden", contains: true }]);
    await setModelHidden(ctx.db, adminActor, theirs.id, true);
    expect(
      await listCollectionsForModel(ctx.db, ownerActor, theirs.id),
    ).toEqual([{ id: c.id, name: "Saved hidden", contains: false }]);
    expect(await itemRows(c.id)).toHaveLength(1);
  });

  it("flags the own collections that hold a model", async () => {
    const { ownerActor, otherActor } = await setup();
    const m = await makeModel(ownerActor, "Flag");
    const has = await createCollection(ctx.db, ownerActor, {
      name: "Has",
      models: [m.id],
    });
    const lacks = await createCollection(ctx.db, ownerActor, { name: "Lacks" });
    await createCollection(ctx.db, otherActor, {
      name: "Not mine",
      models: [m.id],
    });
    const flags = await listCollectionsForModel(ctx.db, ownerActor, m.id);
    expect(flags).toEqual([
      { id: has.id, name: "Has", contains: true },
      { id: lacks.id, name: "Lacks", contains: false },
    ]);
  });
});
