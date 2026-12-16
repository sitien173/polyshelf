import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { modelFile } from "@/server/db/schema";
import { AppError } from "@/server/services/errors";
import { createUpload, getUploadStatus } from "@/server/services/files";
import { createModel } from "@/server/services/models";
import type { Actor } from "@/server/services/types";
import { createTestUser } from "./helpers/auth";
import { setupTestDb } from "./helpers/db";
import { createTestStorage } from "./helpers/storage";

const ctx = setupTestDb();
const storage = createTestStorage();

function actorOf(userId: string, role: "user" | "admin" = "user"): Actor {
  return {
    userId,
    role,
    apiKeyId: null,
    permission: "read+write",
    channel: "web",
  };
}

async function setup() {
  const owner = await createTestUser(ctx.db);
  const other = await createTestUser(ctx.db);
  const admin = await createTestUser(ctx.db);
  const ownerActor = actorOf(owner.id);
  const created = await createModel(ctx.db, ownerActor, { title: "Status" });
  const upload = await createUpload(ctx.db, storage, ownerActor, created.id, {
    kind: "glb",
    filename: "bad.glb",
    sizeBytes: 10,
    contentType: "model/gltf-binary",
  });
  const report = { reasons: ["Mesh has no vertices"] };
  await ctx.db
    .update(modelFile)
    .set({ status: "rejected", validationReport: report })
    .where(eq(modelFile.id, upload.uploadId));
  return {
    ownerActor,
    otherActor: actorOf(other.id),
    adminActor: actorOf(admin.id, "admin"),
    modelId: created.id,
    uploadId: upload.uploadId,
    report,
  };
}

describe("getUploadStatus", () => {
  it("returns the rejected report to the owner and an admin", async () => {
    const s = await setup();
    for (const actor of [s.ownerActor, s.adminActor]) {
      const status = await getUploadStatus(
        ctx.db,
        actor,
        s.modelId,
        s.uploadId,
      );
      expect(status).toEqual({
        status: "rejected",
        kind: "glb",
        role: null,
        validationReport: s.report,
      });
    }
  });

  it("denies another user and hides unknown uploads", async () => {
    const s = await setup();
    await expect(
      getUploadStatus(ctx.db, s.otherActor, s.modelId, s.uploadId),
    ).rejects.toMatchObject({ code: "forbidden" });
    const missing = getUploadStatus(
      ctx.db,
      s.ownerActor,
      s.modelId,
      "00000000-0000-4000-8000-000000000000",
    );
    await expect(missing).rejects.toBeInstanceOf(AppError);
    await expect(missing).rejects.toMatchObject({ code: "not_found" });
  });
});
