import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { auditLog, category, model } from "@/server/db/schema";
import { AppError } from "@/server/services/errors";
import { updateRequest } from "@/server/services/files";
import { createModel } from "@/server/services/models";
import {
  cancelRequest,
  canSeeRequestNote,
  claimRequest,
  createRequest,
  fulfillRequest,
  getRequest,
  listRequests,
} from "@/server/services/requests";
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

async function newActor(role: "user" | "admin" = "user") {
  const u = await createTestUser(ctx.db, { role });
  return actorOf(u.id, { role });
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

async function auditActions(targetId: string) {
  const rows = await ctx.db
    .select()
    .from(auditLog)
    .where(
      and(eq(auditLog.targetType, "request"), eq(auditLog.targetId, targetId)),
    );
  return rows.map((r) => r.action).sort();
}

const INPUT = { title: "A red fox", prompt: "low poly fox" };

describe("createRequest", () => {
  it("creates an open request with a category", async () => {
    const user = await newActor();
    const created = await createRequest(ctx.db, user, {
      ...INPUT,
      category: "Animals",
    });
    expect(created).toMatchObject({
      title: "A red fox",
      prompt: "low poly fox",
      status: "open",
      requesterId: user.userId,
      claimedBy: null,
      fulfilledModelId: null,
    });
    const [cat] = await ctx.db
      .select()
      .from(category)
      .where(eq(category.slug, "animals"));
    expect(created.categoryId).toBe(cat.id);
    expect((await getRequest(ctx.db, created.id)).id).toBe(created.id);
  });

  it("rejects a read-only actor and an empty title", async () => {
    const user = await newActor();
    expect(
      await code(createRequest(ctx.db, { ...user, permission: "read" }, INPUT)),
    ).toBe("forbidden");
    expect(
      await code(createRequest(ctx.db, user, { ...INPUT, title: "  " })),
    ).toBe("invalid_input");
  });

  it("rate limits requests per user", async () => {
    const user = await newActor();
    for (let i = 0; i < 30; i++) await createRequest(ctx.db, user, INPUT);
    expect(await code(createRequest(ctx.db, user, INPUT))).toBe("rate_limited");
  });
});

describe("getRequest", () => {
  it("throws not_found for an unknown id", async () => {
    expect(await code(getRequest(ctx.db, randomUUID()))).toBe("not_found");
    expect(await code(getRequest(ctx.db, "not-a-uuid"))).toBe("not_found");
  });
});

describe("claimRequest", () => {
  it("lets exactly one of two concurrent claims succeed", async () => {
    const requester = await newActor();
    const a = await newActor();
    const b = await newActor();
    const created = await createRequest(ctx.db, requester, INPUT);
    const results = await Promise.allSettled([
      claimRequest(ctx.db, a, created.id),
      claimRequest(ctx.db, b, created.id),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect((failed[0] as PromiseRejectedResult).reason).toMatchObject({
      code: "conflict",
    });
    const winner = (ok[0] as PromiseFulfilledResult<{ claimedBy: string }>)
      .value;
    const stored = await getRequest(ctx.db, created.id);
    expect(stored.status).toBe("claimed");
    expect(stored.claimedBy).toBe(winner.claimedBy);
    expect(stored.claimedAt).toBeInstanceOf(Date);
    expect(await auditActions(created.id)).toEqual(["request.claim"]);
  });

  it("rejects a second claim, an unknown id, and a read-only actor", async () => {
    const user = await newActor();
    const created = await createRequest(ctx.db, user, INPUT);
    const claimer = await newActor();
    await claimRequest(ctx.db, claimer, created.id);
    expect(await code(claimRequest(ctx.db, user, created.id))).toBe("conflict");
    expect(await code(claimRequest(ctx.db, user, randomUUID()))).toBe(
      "not_found",
    );
    const other = await createRequest(ctx.db, user, INPUT);
    expect(
      await code(
        claimRequest(ctx.db, { ...claimer, permission: "read" }, other.id),
      ),
    ).toBe("forbidden");
    expect((await getRequest(ctx.db, other.id)).status).toBe("open");
  });
});

describe("cancelRequest", () => {
  it("throws forbidden for a user who is not the requester or an admin", async () => {
    const requester = await newActor();
    const stranger = await newActor();
    const created = await createRequest(ctx.db, requester, INPUT);
    expect(await code(cancelRequest(ctx.db, stranger, created.id))).toBe(
      "forbidden",
    );
    expect((await getRequest(ctx.db, created.id)).status).toBe("open");
  });

  it("lets the requester and an admin cancel and writes audit rows", async () => {
    const requester = await newActor();
    const admin = await newActor("admin");
    const mine = await createRequest(ctx.db, requester, INPUT);
    const cancelled = await cancelRequest(ctx.db, requester, mine.id);
    expect(cancelled.status).toBe("cancelled");
    expect(await auditActions(mine.id)).toEqual(["request.cancel"]);

    const claimed = await createRequest(ctx.db, requester, INPUT);
    await claimRequest(ctx.db, await newActor(), claimed.id);
    expect((await cancelRequest(ctx.db, admin, claimed.id)).status).toBe(
      "cancelled",
    );
  });

  it("rejects cancel on a finished request", async () => {
    const requester = await newActor();
    const created = await createRequest(ctx.db, requester, INPUT);
    await cancelRequest(ctx.db, requester, created.id);
    expect(await code(cancelRequest(ctx.db, requester, created.id))).toBe(
      "conflict",
    );
    expect(await code(claimRequest(ctx.db, requester, created.id))).toBe(
      "conflict",
    );
  });
});

describe("fulfillRequest", () => {
  async function claimedRequest() {
    const requester = await newActor();
    const claimer = await newActor();
    const created = await createRequest(ctx.db, requester, INPUT);
    await claimRequest(ctx.db, claimer, created.id);
    return { requester, claimer, id: created.id };
  }

  it("rejects fulfill on an open request", async () => {
    const requester = await newActor();
    const created = await createRequest(ctx.db, requester, INPUT);
    const mine = await createModel(ctx.db, requester, { title: "Fox" });
    expect(
      await code(fulfillRequest(ctx.db, requester, created.id, mine.id)),
    ).toBe("conflict");
    expect((await getRequest(ctx.db, created.id)).status).toBe("open");
  });

  it("sets fulfilled_model_id and status fulfilled for the claimer", async () => {
    const { claimer, id } = await claimedRequest();
    const made = await createModel(ctx.db, claimer, { title: "Fox" });
    const done = await fulfillRequest(ctx.db, claimer, id, made.slug);
    expect(done).toMatchObject({
      status: "fulfilled",
      fulfilledModelId: made.id,
    });
    expect(await auditActions(id)).toEqual([
      "request.claim",
      "request.fulfill",
    ]);
    expect(await code(fulfillRequest(ctx.db, claimer, id, made.id))).toBe(
      "conflict",
    );
  });

  it("rejects a user who is not the claimer", async () => {
    const { requester, id } = await claimedRequest();
    const made = await createModel(ctx.db, requester, { title: "Fox" });
    expect(await code(fulfillRequest(ctx.db, requester, id, made.id))).toBe(
      "forbidden",
    );
    expect((await getRequest(ctx.db, id)).status).toBe("claimed");
  });

  it("rejects the claimer with a model of another owner", async () => {
    const { requester, claimer, id } = await claimedRequest();
    const foreign = await createModel(ctx.db, requester, { title: "Other" });
    expect(await code(fulfillRequest(ctx.db, claimer, id, foreign.id))).toBe(
      "forbidden",
    );
    expect(await code(fulfillRequest(ctx.db, claimer, id, randomUUID()))).toBe(
      "not_found",
    );
    expect((await getRequest(ctx.db, id)).status).toBe("claimed");
  });

  it("rejects a deleted model", async () => {
    const { claimer, id } = await claimedRequest();
    const made = await createModel(ctx.db, claimer, { title: "Gone" });
    await ctx.db
      .update(model)
      .set({ deletedAt: new Date() })
      .where(eq(model.id, made.id));
    expect(await code(fulfillRequest(ctx.db, claimer, id, made.id))).toBe(
      "not_found",
    );
  });

  it("lets an admin fulfill with any model", async () => {
    const { requester, id } = await claimedRequest();
    const admin = await newActor("admin");
    const foreign = await createModel(ctx.db, requester, { title: "Any" });
    const done = await fulfillRequest(ctx.db, admin, id, foreign.id);
    expect(done).toMatchObject({
      status: "fulfilled",
      fulfilledModelId: foreign.id,
    });
  });
});

describe("listRequests", () => {
  it("filters by status and owner and pages with a cursor", async () => {
    const owner = await newActor();
    const other = await newActor();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      ids.push((await createRequest(ctx.db, owner, INPUT)).id);
    }
    const foreign = await createRequest(ctx.db, other, INPUT);
    await claimRequest(ctx.db, other, ids[0]);

    const mine = await listRequests(ctx.db, { mine: owner, limit: 2 });
    expect(mine.items.map((r) => r.id)).toEqual([ids[2], ids[1]]);
    expect(mine.nextCursor).not.toBeNull();
    const next = await listRequests(ctx.db, {
      mine: owner,
      limit: 2,
      cursor: mine.nextCursor ?? "",
    });
    expect(next.items.map((r) => r.id)).toEqual([ids[0]]);
    expect(next.nextCursor).toBeNull();

    const claimed = await listRequests(ctx.db, { status: "claimed" });
    expect(claimed.items.map((r) => r.id)).toContain(ids[0]);
    expect(claimed.items.every((r) => r.status === "claimed")).toBe(true);
    const open = await listRequests(ctx.db, { status: "open", limit: 60 });
    expect(open.items.map((r) => r.id)).toContain(foreign.id);
    expect(open.items.map((r) => r.id)).not.toContain(ids[0]);
    expect(await code(listRequests(ctx.db, { cursor: "bad" }))).toBe(
      "invalid_input",
    );
  });
});

describe("request note", () => {
  it("stores the note on create and shows it only to the requester, the claimer, and admins", async () => {
    const requester = await newActor();
    const claimer = await newActor();
    const other = await newActor();
    const admin = await newActor("admin");
    const made = await createRequest(ctx.db, requester, {
      ...INPUT,
      note: "private words",
    });
    expect(made.note).toBe("private words");
    const claimed = await claimRequest(ctx.db, claimer, made.id);
    expect(canSeeRequestNote(claimed, requester)).toBe(true);
    expect(canSeeRequestNote(claimed, claimer)).toBe(true);
    expect(canSeeRequestNote(claimed, admin)).toBe(true);
    expect(canSeeRequestNote(claimed, other)).toBe(false);
    expect(canSeeRequestNote(claimed, null)).toBe(false);
  });

  it("defaults the note to an empty string", async () => {
    const requester = await newActor();
    const made = await createRequest(ctx.db, requester, INPUT);
    expect(made.note).toBe("");
  });
});

describe("updateRequest", () => {
  it("lets the requester edit an open request and audits it without the note", async () => {
    const requester = await newActor();
    const made = await createRequest(ctx.db, requester, INPUT);
    const { request: updated } = await updateRequest(
      ctx.db,
      storage,
      requester,
      made.id,
      {
        title: "A blue fox",
        note: "secret",
      },
    );
    expect(updated.title).toBe("A blue fox");
    expect(updated.prompt).toBe(INPUT.prompt);
    expect(updated.note).toBe("secret");
    expect(await auditActions(made.id)).toContain("request.update");
    const rows = await ctx.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.targetId, made.id));
    expect(JSON.stringify(rows)).not.toContain("secret");
  });

  it("fails and changes nothing on a claimed request", async () => {
    const requester = await newActor();
    const claimer = await newActor();
    const made = await createRequest(ctx.db, requester, INPUT);
    await claimRequest(ctx.db, claimer, made.id);
    expect(
      await code(
        updateRequest(ctx.db, storage, requester, made.id, { title: "No" }),
      ),
    ).toBe("conflict");
    const after = await getRequest(ctx.db, made.id);
    expect(after.title).toBe(INPUT.title);
  });

  it("fails for another user, a claimer, and an admin, and changes nothing", async () => {
    const requester = await newActor();
    const other = await newActor();
    const admin = await newActor("admin");
    const made = await createRequest(ctx.db, requester, INPUT);
    for (const actor of [other, admin]) {
      expect(
        await code(
          updateRequest(ctx.db, storage, actor, made.id, { title: "No" }),
        ),
      ).toBe("forbidden");
    }
    expect((await getRequest(ctx.db, made.id)).title).toBe(INPUT.title);
  });

  it("rejects an empty title and a read-only actor", async () => {
    const requester = await newActor();
    const made = await createRequest(ctx.db, requester, INPUT);
    expect(
      await code(
        updateRequest(ctx.db, storage, requester, made.id, { title: " " }),
      ),
    ).toBe("invalid_input");
    expect(
      await code(
        updateRequest(
          ctx.db,
          storage,
          { ...requester, permission: "read" },
          made.id,
          { title: "No" },
        ),
      ),
    ).toBe("forbidden");
  });
});
