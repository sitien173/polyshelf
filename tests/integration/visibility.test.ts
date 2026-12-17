import { and, eq, inArray } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { model } from "@/server/db/schema";
import { createModel, loadVisibleModel } from "@/server/services/models";
import type { Actor } from "@/server/services/types";
import { visibleModelCondition } from "@/server/services/visibility";
import { createTestUser } from "./helpers/auth";
import { setupTestDb } from "./helpers/db";

const ctx = setupTestDb();

function actorOf(userId: string, role: "user" | "admin" = "user"): Actor {
  return {
    userId,
    role,
    apiKeyId: null,
    permission: "read+write",
    channel: "web",
  };
}

async function fixtures() {
  const owner = await createTestUser(ctx.db);
  const other = await createTestUser(ctx.db);
  const admin = await createTestUser(ctx.db, { role: "admin" });
  const ownerActor = actorOf(owner.id);
  const make = async (
    title: string,
    over: Partial<typeof model.$inferInsert>,
  ) => {
    const created = await createModel(ctx.db, ownerActor, { title });
    await ctx.db.update(model).set(over).where(eq(model.id, created.id));
    return created.id;
  };
  const ids = {
    shown: await make("shown", { status: "ready" }),
    unlisted: await make("unlisted", {
      status: "ready",
      visibility: "unlisted",
    }),
    draft: await make("draft", { status: "draft" }),
    hidden: await make("hidden", { status: "hidden" }),
    deleted: await make("deleted", {
      status: "ready",
      deletedAt: new Date(),
    }),
  };
  return {
    ids,
    ownerActor,
    otherActor: actorOf(other.id),
    adminActor: actorOf(admin.id, "admin"),
  };
}

async function visibleTo(
  viewer: Actor | null,
  ids: string[],
  opts?: { link: boolean },
) {
  const rows = await ctx.db
    .select({ id: model.id })
    .from(model)
    .where(and(inArray(model.id, ids), visibleModelCondition(viewer, opts)));
  return rows.map((r) => r.id).sort();
}

describe("visibleModelCondition", () => {
  it("lets an anonymous viewer and another user see only ready, public, not deleted models", async () => {
    const { ids, otherActor } = await fixtures();
    const all = Object.values(ids);
    expect(await visibleTo(null, all)).toEqual([ids.shown]);
    expect(await visibleTo(otherActor, all)).toEqual([ids.shown]);
  });

  it("lets an admin also see hidden models, but not drafts, unlisted, or deleted ones", async () => {
    const { ids, adminActor } = await fixtures();
    expect(await visibleTo(adminActor, Object.values(ids))).toEqual(
      [ids.shown, ids.hidden].sort(),
    );
  });

  it("includes unlisted models for a direct link and keeps the other rules", async () => {
    const { ids, otherActor } = await fixtures();
    expect(
      await visibleTo(otherActor, Object.values(ids), { link: true }),
    ).toEqual([ids.shown, ids.unlisted].sort());
  });
});

describe("loadVisibleModel", () => {
  it("keeps the rules of v1 for link, owner, and admin access", async () => {
    const { ids, ownerActor, otherActor, adminActor } = await fixtures();
    const loads = (viewer: Actor | null, id: string) =>
      loadVisibleModel(ctx.db, viewer, id).then(
        () => true,
        () => false,
      );
    expect(await loads(null, ids.unlisted)).toBe(true);
    expect(await loads(otherActor, ids.draft)).toBe(false);
    expect(await loads(otherActor, ids.hidden)).toBe(false);
    expect(await loads(otherActor, ids.deleted)).toBe(false);
    for (const id of Object.values(ids)) {
      expect(await loads(ownerActor, id)).toBe(true);
      expect(await loads(adminActor, id)).toBe(true);
    }
  });
});
