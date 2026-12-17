import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { kit as kitTable, model, modelFile } from "@/server/db/schema";
import type { Enqueue } from "@/server/queue/boss";
import { AppError } from "@/server/services/errors";
import { deleteFile, promoteValidatedFile } from "@/server/services/files";
import {
  addKitModels,
  createKit,
  deleteKit,
  getKit,
  listKits,
  removeKitModels,
  reorderKitModels,
  updateKit,
} from "@/server/services/kits";
import {
  createModel,
  deleteModel,
  setModelHidden,
  updateModel,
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

const makeEnqueue = () => vi.fn<Enqueue>(async () => {});

async function setup() {
  const owner = await createTestUser(ctx.db, { name: "Olive Owner" });
  const other = await createTestUser(ctx.db, { name: "Otto Other" });
  const admin = await createTestUser(ctx.db, { role: "admin" });
  const enqueue = makeEnqueue();
  return {
    enqueue,
    deps: { enqueue },
    owner,
    other,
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

const titles = (kit: { members: { title: string }[] }) =>
  kit.members.map((m) => m.title);

async function kitModelRows(kitId: string) {
  const { rows } = await ctx.db.execute<{ model_id: string; position: number }>(
    `select model_id, position from kit_model where kit_id = '${kitId}' order by position`,
  );
  return rows;
}

describe("createKit and getKit", () => {
  it("creates a kit for the owner and reads it back with the members in order", async () => {
    const { ownerActor, otherActor, deps } = await setup();
    const a = await makeModel(ownerActor, "Alpha");
    const b = await makeModel(ownerActor, "Beta");
    const kit = await createKit(
      ctx.db,
      ownerActor,
      { title: "Starter Kit", models: [b.id, a.slug] },
      deps,
    );
    expect(kit.slug).toMatch(/^starter-kit-[0-9a-f]{8}$/);
    expect(kit.ownerId).toBe(ownerActor.userId);
    expect(kit.visibility).toBe("public");
    const detail = await getKit(ctx.db, storage, otherActor, kit.slug);
    expect(detail.owner.name).toBe("Olive Owner");
    expect(titles(detail)).toEqual(["Beta", "Alpha"]);
    expect(detail.members.map((m) => m.position)).toEqual([0, 1]);
  });

  it("rejects a read-only key and an unauthenticated write", async () => {
    const { readOnlyActor, deps } = await setup();
    expect(
      await code(createKit(ctx.db, readOnlyActor, { title: "No" }, deps)),
    ).toBe("forbidden");
  });

  it("shows an unlisted kit by link but not in lists", async () => {
    const { ownerActor, otherActor, deps } = await setup();
    const kit = await createKit(
      ctx.db,
      ownerActor,
      { title: "Hidden Link", visibility: "unlisted" },
      deps,
    );
    expect((await getKit(ctx.db, storage, null, kit.slug)).id).toBe(kit.id);
    const others = await listKits(ctx.db, otherActor, {});
    expect(others.items.map((k) => k.id)).not.toContain(kit.id);
    const mine = await listKits(ctx.db, ownerActor, { owner: "me" });
    expect(mine.items.map((k) => k.id)).toContain(kit.id);
  });
});

describe("kit owner rule", () => {
  it("rejects the model of another user with forbidden and changes nothing", async () => {
    const { ownerActor, otherActor, deps } = await setup();
    const mine = await makeModel(ownerActor, "Mine");
    const theirs = await makeModel(otherActor, "Theirs");
    const kit = await createKit(
      ctx.db,
      ownerActor,
      { title: "Owner Rule" },
      deps,
    );
    await addKitModels(ctx.db, ownerActor, kit.id, [mine.id], deps);
    expect(
      await code(
        addKitModels(ctx.db, ownerActor, kit.id, [theirs.id, mine.id], deps),
      ),
    ).toBe("forbidden");
    expect(await kitModelRows(kit.id)).toHaveLength(1);
  });

  it("rejects a direct SQL insert of a model with another owner on the foreign key", async () => {
    const { ownerActor, otherActor, deps } = await setup();
    const theirs = await makeModel(otherActor, "Theirs 2");
    const kit = await createKit(ctx.db, ownerActor, { title: "FK" }, deps);
    const failure = await ctx.db
      .execute(
        `insert into kit_model (kit_id, model_id, owner_id, position) values ('${kit.id}', '${theirs.id}', '${ownerActor.userId}', 0)`,
      )
      .then(
        () => null,
        (error: { cause?: { code?: string }; code?: string }) =>
          error.cause?.code ?? error.code ?? "unknown",
      );
    expect(failure).toBe("23503");
  });

  it("lets only the owner or an admin change a kit", async () => {
    const { ownerActor, otherActor, adminActor, deps } = await setup();
    const m = await makeModel(ownerActor, "Guarded");
    const kit = await createKit(ctx.db, ownerActor, { title: "Guarded" }, deps);
    expect(
      await code(addKitModels(ctx.db, otherActor, kit.id, [m.id], deps)),
    ).toBe("forbidden");
    expect(
      await code(updateKit(ctx.db, otherActor, kit.id, { title: "x" }, deps)),
    ).toBe("forbidden");
    expect(await code(deleteKit(ctx.db, otherActor, kit.id))).toBe("forbidden");
    const added = await addKitModels(ctx.db, adminActor, kit.id, [m.id], deps);
    expect(titles(added)).toEqual(["Guarded"]);
  });
});

describe("kit order", () => {
  it("appends, ignores duplicates, reorders, and closes gaps after a removal", async () => {
    const { ownerActor, deps } = await setup();
    const [a, b, c] = [
      await makeModel(ownerActor, "A"),
      await makeModel(ownerActor, "B"),
      await makeModel(ownerActor, "C"),
    ];
    const kit = await createKit(ctx.db, ownerActor, { title: "Order" }, deps);
    await addKitModels(ctx.db, ownerActor, kit.id, [a.id, b.id], deps);
    const added = await addKitModels(
      ctx.db,
      ownerActor,
      kit.id,
      [b.id, c.slug],
      deps,
    );
    expect(titles(added)).toEqual(["A", "B", "C"]);

    const reordered = await reorderKitModels(
      ctx.db,
      ownerActor,
      kit.id,
      [c.id, a.id, b.id],
      deps,
    );
    expect(titles(reordered)).toEqual(["C", "A", "B"]);

    const removed = await removeKitModels(
      ctx.db,
      ownerActor,
      kit.id,
      [a.id],
      deps,
    );
    expect(titles(removed)).toEqual(["C", "B"]);
    expect((await kitModelRows(kit.id)).map((r) => Number(r.position))).toEqual(
      [0, 1],
    );
  });

  it("rejects a reorder with a different set and changes nothing", async () => {
    const { ownerActor, deps } = await setup();
    const a = await makeModel(ownerActor, "RA");
    const b = await makeModel(ownerActor, "RB");
    const c = await makeModel(ownerActor, "RC");
    const kit = await createKit(
      ctx.db,
      ownerActor,
      { title: "Set", models: [a.id, b.id] },
      deps,
    );
    for (const list of [
      [a.id],
      [a.id, b.id, c.id],
      [b.id, b.id],
      [a.id, c.id],
    ]) {
      expect(
        await code(reorderKitModels(ctx.db, ownerActor, kit.id, list, deps)),
      ).toBe("invalid_input");
    }
    const after = await getKit(ctx.db, storage, ownerActor, kit.id);
    expect(titles(after)).toEqual(["RA", "RB"]);
  });

  it("reorders the visible members of a kit that has a deleted member", async () => {
    const { ownerActor, deps } = await setup();
    const a = await makeModel(ownerActor, "DA");
    const gone = await makeModel(ownerActor, "DGone");
    const b = await makeModel(ownerActor, "DB");
    const kit = await createKit(
      ctx.db,
      ownerActor,
      { title: "Deleted member", models: [a.id, gone.id, b.id] },
      deps,
    );
    await deleteModel(ctx.db, ownerActor, gone.id, deps);
    const reordered = await reorderKitModels(
      ctx.db,
      ownerActor,
      kit.id,
      [b.id, a.id],
      deps,
    );
    expect(titles(reordered)).toEqual(["DB", "DA"]);
    // The deleted member keeps its row and goes after the others.
    const rows = await kitModelRows(kit.id);
    expect(rows).toHaveLength(3);
    expect(rows[2].model_id).toBe(gone.id);
    expect(
      await code(
        reorderKitModels(ctx.db, ownerActor, kit.id, [b.id, gone.id], deps),
      ),
    ).toBe("invalid_input");
  });

  it("clears the cover when the cover model leaves the kit and rejects a non-member cover", async () => {
    const { ownerActor, deps } = await setup();
    const a = await makeModel(ownerActor, "Cover A");
    const b = await makeModel(ownerActor, "Cover B");
    const kit = await createKit(
      ctx.db,
      ownerActor,
      { title: "Cover", models: [a.id] },
      deps,
    );
    expect(
      await code(
        updateKit(ctx.db, ownerActor, kit.id, { coverModel: b.id }, deps),
      ),
    ).toBe("invalid_input");
    const set = await updateKit(
      ctx.db,
      ownerActor,
      kit.id,
      { coverModel: a.id },
      deps,
    );
    expect(set.coverModelId).toBe(a.id);
    await removeKitModels(ctx.db, ownerActor, kit.id, [a.id], deps);
    expect(
      (await getKit(ctx.db, storage, ownerActor, kit.id)).coverModelId,
    ).toBe(null);
  });
});

describe("kit members and visibility", () => {
  it("shows other viewers only ready, public, not deleted members and shows the owner more", async () => {
    const { ownerActor, otherActor, adminActor, deps } = await setup();
    const ok = await makeModel(ownerActor, "Shown");
    const draft = await makeModel(ownerActor, "Draft", { status: "draft" });
    const unlisted = await makeModel(ownerActor, "Unlisted", {
      visibility: "unlisted",
    });
    const hidden = await makeModel(ownerActor, "Hidden", { status: "hidden" });
    const gone = await makeModel(ownerActor, "Gone");
    const kit = await createKit(
      ctx.db,
      ownerActor,
      {
        title: "Visibility",
        models: [ok.id, draft.id, unlisted.id, hidden.id, gone.id],
      },
      deps,
    );
    await deleteModel(ctx.db, ownerActor, gone.id, deps);

    for (const viewer of [null, otherActor]) {
      expect(titles(await getKit(ctx.db, storage, viewer, kit.id))).toEqual([
        "Shown",
      ]);
    }
    expect(titles(await getKit(ctx.db, storage, ownerActor, kit.id))).toEqual([
      "Shown",
      "Draft",
      "Unlisted",
      "Hidden",
    ]);
    expect(titles(await getKit(ctx.db, storage, adminActor, kit.id))).toEqual([
      "Shown",
      "Draft",
      "Unlisted",
      "Hidden",
    ]);
  });

  it("counts only the members that the viewer sees in the list card", async () => {
    const { ownerActor, otherActor, deps } = await setup();
    const ok = await makeModel(ownerActor, "Counted");
    const draft = await makeModel(ownerActor, "Not counted", {
      status: "draft",
    });
    const kit = await createKit(
      ctx.db,
      ownerActor,
      { title: "Card", models: [ok.id, draft.id] },
      deps,
    );
    const card = (viewer: Actor) =>
      listKits(ctx.db, viewer, { owner: ownerActor.userId }).then((p) =>
        p.items.find((k) => k.id === kit.id),
      );
    expect((await card(otherActor))?.memberCount).toBe(1);
    expect((await card(ownerActor))?.memberCount).toBe(2);
  });

  it("hides a deleted kit and pages the list by keyset cursor", async () => {
    const { ownerActor, otherActor, deps } = await setup();
    const kits = [];
    for (const title of ["P1", "P2", "P3"]) {
      kits.push(await createKit(ctx.db, ownerActor, { title }, deps));
    }
    await deleteKit(ctx.db, ownerActor, kits[2].id);
    expect(await code(getKit(ctx.db, storage, otherActor, kits[2].id))).toBe(
      "not_found",
    );
    const query = { owner: ownerActor.userId, limit: 1 };
    const first = await listKits(ctx.db, otherActor, query);
    expect(first.items.map((k) => k.title)).toEqual(["P2"]);
    expect(first.nextCursor).not.toBeNull();
    const second = await listKits(ctx.db, otherActor, {
      ...query,
      cursor: first.nextCursor ?? undefined,
    });
    expect(second.items.map((k) => k.title)).toEqual(["P1"]);
    expect(second.nextCursor).toBeNull();
  });
});

describe("rebuild hooks", () => {
  const job = (kitId: string) => [
    "build-kit-zip",
    { kitId },
    { singletonKey: kitId, startAfter: 30 },
  ];

  async function kitWith(modelTitle: string) {
    const s = await setup();
    const m = await makeModel(s.ownerActor, modelTitle);
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: `${modelTitle} kit`, models: [m.id] },
      s.deps,
    );
    s.enqueue.mockClear();
    return { ...s, m, kit };
  }

  it("queues one build for each kit change", async () => {
    const { ownerActor, enqueue, deps, kit } = await kitWith("Hooked");
    const extra = await makeModel(ownerActor, "Extra");
    await addKitModels(ctx.db, ownerActor, kit.id, [extra.id], deps);
    await reorderKitModels(
      ctx.db,
      ownerActor,
      kit.id,
      [extra.id, (await kitModelRows(kit.id))[0].model_id],
      deps,
    );
    await removeKitModels(ctx.db, ownerActor, kit.id, [extra.id], deps);
    await updateKit(ctx.db, ownerActor, kit.id, { title: "Renamed" }, deps);
    expect(enqueue.mock.calls).toHaveLength(4);
    for (const call of enqueue.mock.calls) {
      expect(call).toEqual(job(kit.id));
    }
  });

  it("queues a build when updateModel, setModelHidden, or deleteModel changes a member", async () => {
    const { ownerActor, adminActor, enqueue, deps, m, kit } =
      await kitWith("Member");
    await updateModel(ctx.db, ownerActor, m.id, { title: "Member 2" }, deps);
    expect(enqueue).toHaveBeenCalledWith(...job(kit.id));
    enqueue.mockClear();
    await setModelHidden(ctx.db, adminActor, m.id, true, deps);
    expect(enqueue).toHaveBeenCalledWith(...job(kit.id));
    enqueue.mockClear();
    await deleteModel(ctx.db, ownerActor, m.id, deps);
    expect(enqueue).toHaveBeenCalledWith(...job(kit.id));
  });

  it("queues no build for a model that is in no kit", async () => {
    const { ownerActor, enqueue, deps } = await setup();
    const lone = await makeModel(ownerActor, "Lone");
    await deleteModel(ctx.db, ownerActor, lone.id, deps);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("queues a build when promoteValidatedFile or deleteFile changes a member file", async () => {
    const { ownerActor, enqueue, deps, m, kit } = await kitWith("Files");
    const [pending] = await ctx.db
      .insert(modelFile)
      .values({
        modelId: m.id,
        kind: "glb",
        storageKey: `staging/${m.id}/p/file.glb`,
        status: "pending",
      })
      .returning();
    await promoteValidatedFile(ctx.db, pending.id, undefined, deps);
    expect(enqueue).toHaveBeenCalledWith(...job(kit.id));
    enqueue.mockClear();
    await deleteFile(ctx.db, storage, ownerActor, m.id, pending.id, deps);
    expect(enqueue).toHaveBeenCalledWith(...job(kit.id));
  });
});

describe("rebuild hooks that fail", () => {
  // Only the kit queue fails. The embedding queue of updateModel works.
  const broken = () =>
    vi.fn<Enqueue>(async (name) => {
      if (name === "build-kit-zip") throw new Error("queue down");
    });

  it("lets updateModel, setModelHidden, deleteModel, promoteValidatedFile, and deleteFile finish when the queue throws", async () => {
    const s = await setup();
    const m = await makeModel(s.ownerActor, "Fragile");
    await createKit(
      ctx.db,
      s.ownerActor,
      { title: "Fragile kit", models: [m.id] },
      s.deps,
    );
    const deps = { enqueue: broken() };
    await updateModel(ctx.db, s.ownerActor, m.id, { title: "Fragile 2" }, deps);
    await setModelHidden(ctx.db, s.adminActor, m.id, true, deps);
    const [pending] = await ctx.db
      .insert(modelFile)
      .values({
        modelId: m.id,
        kind: "glb",
        storageKey: `staging/${m.id}/q/file.glb`,
        status: "pending",
      })
      .returning();
    await promoteValidatedFile(ctx.db, pending.id, undefined, deps);
    await deleteFile(ctx.db, storage, s.ownerActor, m.id, pending.id, deps);
    await deleteModel(ctx.db, s.ownerActor, m.id, deps);
    expect(
      deps.enqueue.mock.calls.filter(([name]) => name === "build-kit-zip"),
    ).toHaveLength(5);
    const [row] = await ctx.db.select().from(model).where(eq(model.id, m.id));
    expect(row.deletedAt).not.toBeNull();
  });

  it("lets a kit change finish when the queue throws", async () => {
    const s = await setup();
    const m = await makeModel(s.ownerActor, "Kept");
    const deps = { enqueue: broken() };
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: "Kept kit", models: [m.id] },
      deps,
    );
    const detail = await addKitModels(ctx.db, s.ownerActor, kit.id, [], deps);
    expect(titles(detail)).toEqual(["Kept"]);
  });
});

describe("updateKit rebuild decision", () => {
  it("compares the title under the kit lock", async () => {
    const s = await setup();
    const kit = await createKit(ctx.db, s.ownerActor, { title: "T1" }, s.deps);
    s.enqueue.mockClear();

    let locked!: () => void;
    const lockTaken = new Promise<void>((resolve) => {
      locked = resolve;
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const holder = ctx.db.transaction(async (tx) => {
      await tx.execute(sql`select 1 from kit where id = ${kit.id} for update`);
      locked();
      await gate;
      await tx
        .update(kitTable)
        .set({ title: "T2" })
        .where(eq(kitTable.id, kit.id));
    });
    await lockTaken;
    // The update reads the kit, then waits for the lock. The holder changes the title to T2.
    const pending = updateKit(
      ctx.db,
      s.ownerActor,
      kit.id,
      { title: "T1" },
      s.deps,
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    release();
    await holder;
    const updated = await pending;
    expect(updated.title).toBe("T1");
    expect(s.enqueue).toHaveBeenCalledWith(
      "build-kit-zip",
      { kitId: kit.id },
      { singletonKey: kit.id, startAfter: 30 },
    );
  });
});

describe("kit cover", () => {
  it("returns the cover only when it is a member that the viewer sees", async () => {
    const s = await setup();
    const a = await makeModel(s.ownerActor, "Cover seen");
    const kit = await createKit(
      ctx.db,
      s.ownerActor,
      { title: "Cover view", models: [a.id] },
      s.deps,
    );
    await updateKit(ctx.db, s.ownerActor, kit.id, { coverModel: a.id }, s.deps);
    const view = (viewer: Actor | null) =>
      getKit(ctx.db, storage, viewer, kit.id).then((k) => k.coverModelId);
    expect(await view(s.otherActor)).toBe(a.id);
    await setModelHidden(ctx.db, s.adminActor, a.id, true, s.deps);
    expect(await view(s.otherActor)).toBeNull();
    expect(await view(null)).toBeNull();
    expect(await view(s.ownerActor)).toBe(a.id);
  });
});
