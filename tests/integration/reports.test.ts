import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { auditLog, model, modelReport } from "@/server/db/schema";
import { AppError } from "@/server/services/errors";
import { createModel, listModels } from "@/server/services/models";
import {
  createReport,
  listReports,
  resolveReport,
} from "@/server/services/reports";
import { searchModels } from "@/server/services/search";
import type { Actor } from "@/server/services/types";
import { createTestUser } from "./helpers/auth";
import { setupTestDb } from "./helpers/db";

const ctx = setupTestDb();

beforeEach(() => {
  vi.stubEnv("VOYAGE_API_KEY", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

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

async function readyModel(owner: Actor, title: string) {
  const created = await createModel(ctx.db, owner, { title });
  await ctx.db
    .update(model)
    .set({ status: "ready" })
    .where(eq(model.id, created.id));
  return created;
}

async function firstReportId(modelId: string) {
  const [row] = await ctx.db
    .select()
    .from(modelReport)
    .where(eq(modelReport.modelId, modelId));
  return row.id;
}

async function auditActions(targetType: string, targetId: string) {
  const rows = await ctx.db
    .select()
    .from(auditLog)
    .where(
      and(eq(auditLog.targetType, targetType), eq(auditLog.targetId, targetId)),
    );
  return rows.map((r) => r.action).sort();
}

describe("createReport", () => {
  it("stores an open report for a visible model", async () => {
    const owner = await newActor();
    const reporter = await newActor();
    const made = await readyModel(owner, "Lamp");
    await createReport(ctx.db, reporter, made.slug, {
      reason: "spam",
      details: "ad text",
    });
    const [row] = await ctx.db
      .select()
      .from(modelReport)
      .where(eq(modelReport.modelId, made.id));
    expect(row).toMatchObject({
      reporterId: reporter.userId,
      reason: "spam",
      details: "ad text",
      status: "open",
    });
  });

  it("hides existence of unknown and draft models and rejects read-only keys", async () => {
    const owner = await newActor();
    const reporter = await newActor();
    const draft = await createModel(ctx.db, owner, { title: "Draft" });
    expect(
      await code(createReport(ctx.db, reporter, draft.id, { reason: "other" })),
    ).toBe("not_found");
    expect(
      await code(
        createReport(ctx.db, reporter, randomUUID(), { reason: "other" }),
      ),
    ).toBe("not_found");
    const made = await readyModel(owner, "Lamp 2");
    expect(
      await code(
        createReport(ctx.db, { ...reporter, permission: "read" }, made.id, {
          reason: "other",
        }),
      ),
    ).toBe("forbidden");
  });

  it("rate limits reports per user", async () => {
    const owner = await newActor();
    const reporter = await newActor();
    const made = await readyModel(owner, "Lamp 3");
    for (let i = 0; i < 20; i++) {
      await createReport(ctx.db, reporter, made.id, { reason: "spam" });
    }
    expect(
      await code(createReport(ctx.db, reporter, made.id, { reason: "spam" })),
    ).toBe("rate_limited");
  });
});

describe("listReports", () => {
  it("throws forbidden for a non-admin", async () => {
    const user = await newActor();
    expect(await code(listReports(ctx.db, user, {}))).toBe("forbidden");
  });

  it("lists reports for an admin, filters by status, and pages", async () => {
    const owner = await newActor();
    const reporter = await newActor();
    const admin = await newActor("admin");
    const made = await readyModel(owner, "Listed");
    for (let i = 0; i < 3; i++) {
      await createReport(ctx.db, reporter, made.id, { reason: "offensive" });
    }
    const [first] = (await listReports(ctx.db, admin, { status: "open" }))
      .items;
    expect(first).toMatchObject({
      modelId: made.id,
      modelSlug: made.slug,
      modelTitle: "Listed",
    });
    await resolveReport(ctx.db, admin, first.id, "dismiss");
    const dismissed = await listReports(ctx.db, admin, { status: "dismissed" });
    expect(dismissed.items.map((r) => r.id)).toContain(first.id);
    const open = await listReports(ctx.db, admin, { status: "open" });
    expect(open.items.map((r) => r.id)).not.toContain(first.id);
    expect(await code(listReports(ctx.db, admin, { cursor: "bad" }))).toBe(
      "invalid_input",
    );
  });
});

describe("resolveReport", () => {
  async function reported(title: string) {
    const owner = await newActor();
    const reporter = await newActor();
    const made = await readyModel(owner, title);
    await createReport(ctx.db, reporter, made.id, { reason: "illegal" });
    return { made, reportId: await firstReportId(made.id) };
  }

  it("throws forbidden for a non-admin and changes nothing", async () => {
    const { made, reportId } = await reported("Nope");
    const user = await newActor();
    expect(await code(resolveReport(ctx.db, user, reportId, "hide"))).toBe(
      "forbidden",
    );
    const [row] = await ctx.db
      .select()
      .from(modelReport)
      .where(eq(modelReport.id, reportId));
    expect(row.status).toBe("open");
    const [m] = await ctx.db.select().from(model).where(eq(model.id, made.id));
    expect(m.status).toBe("ready");
  });

  it("hide removes the model from anonymous list and search", async () => {
    const { made, reportId } = await reported("Zebrafish statue");
    const admin = await newActor("admin");
    const before = await listModels(ctx.db, null, {
      sort: "newest",
      limit: 60,
    });
    expect(before.items.map((i) => i.id)).toContain(made.id);
    const found = await searchModels(ctx.db, null, { q: "Zebrafish" });
    expect(found.items.map((i) => i.id)).toContain(made.id);

    await resolveReport(ctx.db, admin, reportId, "hide");

    const after = await listModels(ctx.db, null, { sort: "newest", limit: 60 });
    expect(after.items.map((i) => i.id)).not.toContain(made.id);
    const gone = await searchModels(ctx.db, null, { q: "Zebrafish" });
    expect(gone.items.map((i) => i.id)).not.toContain(made.id);

    const [row] = await ctx.db
      .select()
      .from(modelReport)
      .where(eq(modelReport.id, reportId));
    expect(row.status).toBe("resolved");
    expect(await auditActions("report", reportId)).toEqual(["report.hide"]);
    expect(await auditActions("model", made.id)).toContain("model.hide");
  });

  it("delete soft-deletes the model and resolves the report", async () => {
    const { made, reportId } = await reported("Delete me");
    const admin = await newActor("admin");
    await resolveReport(ctx.db, admin, reportId, "delete");
    const [m] = await ctx.db.select().from(model).where(eq(model.id, made.id));
    expect(m.deletedAt).not.toBeNull();
    const [row] = await ctx.db
      .select()
      .from(modelReport)
      .where(eq(modelReport.id, reportId));
    expect(row.status).toBe("resolved");
    expect(await auditActions("model", made.id)).toContain("model.delete");
    expect(await auditActions("report", reportId)).toEqual(["report.delete"]);
  });

  it("dismiss keeps the model visible and sets status dismissed", async () => {
    const { made, reportId } = await reported("Keep me");
    const admin = await newActor("admin");
    await resolveReport(ctx.db, admin, reportId, "dismiss");
    const [m] = await ctx.db.select().from(model).where(eq(model.id, made.id));
    expect(m.status).toBe("ready");
    const [row] = await ctx.db
      .select()
      .from(modelReport)
      .where(eq(modelReport.id, reportId));
    expect(row.status).toBe("dismissed");
    expect(await auditActions("report", reportId)).toEqual(["report.dismiss"]);
  });

  it("rejects a closed report and an unknown report", async () => {
    const { reportId } = await reported("Twice");
    const admin = await newActor("admin");
    await resolveReport(ctx.db, admin, reportId, "dismiss");
    expect(await code(resolveReport(ctx.db, admin, reportId, "hide"))).toBe(
      "conflict",
    );
    expect(await code(resolveReport(ctx.db, admin, randomUUID(), "hide"))).toBe(
      "not_found",
    );
  });

  it("resolves a report of an already deleted model", async () => {
    const { made, reportId } = await reported("Already gone");
    const admin = await newActor("admin");
    await ctx.db
      .update(model)
      .set({ deletedAt: new Date() })
      .where(eq(model.id, made.id));
    await resolveReport(ctx.db, admin, reportId, "delete");
    const [row] = await ctx.db
      .select()
      .from(modelReport)
      .where(eq(modelReport.id, reportId));
    expect(row.status).toBe("resolved");
  });
});
