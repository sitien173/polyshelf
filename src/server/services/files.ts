import { randomUUID } from "node:crypto";
import { and, eq, gt, ne, sql } from "drizzle-orm";
import { getEnv } from "@/lib/env";
import { checkRateLimit } from "../auth/rate-limit";
import type { Db } from "../db/client";
import {
  auditLog,
  downloadEvent,
  model,
  modelFile,
  modelMedia,
} from "../db/schema";
import type { Enqueue } from "../queue/boss";
import type { Storage } from "../storage/s3";
import { audit } from "./audit";
import { AppError } from "./errors";
import { loadManagedModel } from "./models";
import type { CreateUploadInput } from "./schemas";
import type { Actor } from "./types";

const PUT_SECONDS = 900;
const DAY_MS = 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EXTENSIONS: Record<CreateUploadInput["kind"], string[]> = {
  glb: ["glb"],
  fbx: ["fbx"],
  obj: ["obj"],
  stl: ["stl"],
  usdz: ["usdz"],
  zip: ["zip"],
  image: ["png", "jpg", "jpeg", "webp"],
};

/**
 * Reduces a client filename to a single path segment of safe characters.
 * The result has no separators and no dot runs, so it cannot escape its prefix.
 */
export function safeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/\.{2,}/g, ".")
    .replace(/^[._]+/, "");
  if (!cleaned) return "file";
  const dot = cleaned.lastIndexOf(".");
  if (dot <= 0 || cleaned.length <= 100) return cleaned.slice(-100);
  return cleaned.slice(0, 100 - (cleaned.length - dot)) + cleaned.slice(dot);
}

function sizeCap(kind: CreateUploadInput["kind"]): number {
  const env = getEnv();
  if (kind === "image") return env.MAX_IMAGE_BYTES;
  if (kind === "glb") return env.MAX_GLB_BYTES;
  return env.MAX_EXTRA_FILE_BYTES;
}

export async function createUpload(
  db: Db,
  storage: Storage,
  actor: Actor,
  modelIdOrSlug: string,
  input: CreateUploadInput,
): Promise<{
  uploadId: string;
  target: "file" | "media";
  uploadUrl: string;
  method: "PUT";
  headers: Record<string, string>;
  expiresAt: string;
}> {
  const current = await loadManagedModel(db, actor, modelIdOrSlug);
  const env = getEnv();

  const filename = safeFilename(input.filename);
  const extension = filename.slice(filename.lastIndexOf(".") + 1).toLowerCase();
  if (!EXTENSIONS[input.kind].includes(extension)) {
    throw new AppError(
      "invalid_input",
      `A ${input.kind} upload needs a .${EXTENSIONS[input.kind].join(" or .")} filename`,
    );
  }
  if (
    input.kind === "image" &&
    !/^image\/(png|jpeg|webp)$/.test(input.contentType)
  ) {
    throw new AppError("invalid_input", "Images must be PNG, JPEG, or WebP");
  }
  if (input.sizeBytes > sizeCap(input.kind)) {
    throw new AppError(
      "payload_too_large",
      "The file is larger than the limit",
    );
  }

  checkRateLimit("upload", actor.userId);
  if (actor.apiKeyId) checkRateLimit("upload", `key:${actor.apiKeyId}`);

  const target = input.kind === "image" ? "media" : "file";
  const uploadId = await db.transaction(async (tx) => {
    // The per-user lock makes the daily count and the audit insert one step, so
    // concurrent calls of one user cannot pass the cap together.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`upload:${actor.userId}`}))`,
    );
    const [{ count: recent }] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.actorUserId, actor.userId),
          eq(auditLog.action, "upload.create"),
          gt(auditLog.createdAt, new Date(Date.now() - DAY_MS)),
        ),
      );
    if (recent >= env.USER_DAILY_UPLOADS) {
      throw new AppError("rate_limited", "Daily upload limit reached");
    }

    // Serializes concurrent uploads to one model, so one row per kind stays unique.
    await tx
      .select({ id: model.id })
      .from(model)
      .where(eq(model.id, current.id))
      .for("update");

    if (input.kind === "image") {
      const id = randomUUID();
      await assertStorageRoom(tx, actor.userId, input.sizeBytes, null);
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(modelMedia)
        .where(eq(modelMedia.modelId, current.id));
      await tx.insert(modelMedia).values({
        id,
        modelId: current.id,
        role: input.role ?? "gallery",
        storageKey: `staging/${current.id}/${id}/${filename}`,
        sort: count,
        sizeBytes: input.sizeBytes,
        status: "pending",
      });
      await audit(tx, actor, "upload.create", "upload", id);
      return id;
    }

    // A replacement is a separate pending row. The ready row stays in place and
    // downloadable until `promoteValidatedFile` swaps them after validation.
    // A repeated upload of one kind replaces the open (pending or rejected) row
    // with a new row. The new file id keeps the final keys of concurrent workers apart.
    const [open] = await tx
      .select({ id: modelFile.id })
      .from(modelFile)
      .where(
        and(
          eq(modelFile.modelId, current.id),
          eq(modelFile.kind, input.kind),
          ne(modelFile.status, "ready"),
        ),
      );
    const id = randomUUID();
    await assertStorageRoom(
      tx,
      actor.userId,
      input.sizeBytes,
      open?.id ?? null,
    );
    const values = {
      storageKey: `staging/${current.id}/${id}/${filename}`,
      sizeBytes: input.sizeBytes,
      sha256: null,
      originalName: input.filename.split(/[\\/]/).pop() ?? filename,
      status: "pending" as const,
      validationReport: null,
    };
    // A job for the old row finds no row and stops. Cleanup removes its staging object.
    if (open) await tx.delete(modelFile).where(eq(modelFile.id, open.id));
    await tx
      .insert(modelFile)
      .values({ id, modelId: current.id, kind: input.kind, ...values });
    await audit(tx, actor, "upload.create", "upload", id);
    return id;
  });

  const key = `staging/${current.id}/${uploadId}/${filename}`;
  const uploadUrl = await storage.presignPut(
    key,
    input.contentType,
    PUT_SECONDS,
  );
  return {
    uploadId,
    target,
    uploadUrl,
    method: "PUT",
    headers: { "Content-Type": input.contentType },
    expiresAt: new Date(Date.now() + PUT_SECONDS * 1000).toISOString(),
  };
}

type Executor = Pick<Db, "select">;

/** Counts file and media bytes of every model the user owns. Rejected rows are free. */
async function assertStorageRoom(
  db: Executor,
  userId: string,
  addBytes: number,
  replacingFileId: string | null,
): Promise<void> {
  const total = (
    column: typeof modelFile.sizeBytes | typeof modelMedia.sizeBytes,
  ) => sql<number>`coalesce(sum(${column}), 0)::bigint`.mapWith(Number);
  const [files] = await db
    .select({ used: total(modelFile.sizeBytes) })
    .from(modelFile)
    .innerJoin(model, eq(model.id, modelFile.modelId))
    .where(
      and(
        eq(model.ownerId, userId),
        ne(modelFile.status, "rejected"),
        replacingFileId ? ne(modelFile.id, replacingFileId) : undefined,
      ),
    );
  const [media] = await db
    .select({ used: total(modelMedia.sizeBytes) })
    .from(modelMedia)
    .innerJoin(model, eq(model.id, modelMedia.modelId))
    .where(and(eq(model.ownerId, userId), ne(modelMedia.status, "rejected")));
  if (files.used + media.used + addBytes > getEnv().USER_STORAGE_CAP_BYTES) {
    throw new AppError("payload_too_large", "Storage limit reached");
  }
}

export async function completeUpload(
  db: Db,
  storage: Storage,
  actor: Actor,
  modelIdOrSlug: string,
  uploadId: string,
  deps: { enqueue: Enqueue },
): Promise<{ status: "processing" }> {
  const current = await loadManagedModel(db, actor, modelIdOrSlug);
  if (!UUID.test(uploadId)) throw new AppError("not_found", "Upload not found");

  const [file] = await db
    .select()
    .from(modelFile)
    .where(and(eq(modelFile.id, uploadId), eq(modelFile.modelId, current.id)));
  const [media] = file
    ? []
    : await db
        .select()
        .from(modelMedia)
        .where(
          and(eq(modelMedia.id, uploadId), eq(modelMedia.modelId, current.id)),
        );
  const row = file ?? media;
  if (!row) throw new AppError("not_found", "Upload not found");
  if (row.status !== "pending" || !row.storageKey.startsWith("staging/")) {
    throw new AppError("conflict", "This upload is already complete");
  }

  const target = file ? "file" : "media";
  const head = await storage.head(row.storageKey);
  if (!head) throw new AppError("invalid_input", "No file was uploaded");

  const cap = file ? sizeCap(file.kind) : getEnv().MAX_IMAGE_BYTES;
  const declared = row.sizeBytes ?? cap;
  if (head.size > declared || head.size > cap) {
    await storage.remove(row.storageKey);
    if (file) {
      await db
        .update(modelFile)
        .set({ status: "rejected" })
        .where(eq(modelFile.id, file.id));
    } else {
      await db
        .update(modelMedia)
        .set({ status: "rejected" })
        .where(eq(modelMedia.id, uploadId));
    }
    throw new AppError("payload_too_large", "The uploaded file is too large");
  }

  if (media) {
    await db
      .update(modelMedia)
      .set({ sizeBytes: head.size })
      .where(eq(modelMedia.id, media.id));
  }
  if (file) {
    await db
      .update(modelFile)
      .set({ sizeBytes: head.size })
      .where(eq(modelFile.id, file.id));
    if (file.kind === "glb" && current.status !== "hidden") {
      // A model with a ready GLB stays ready while a replacement validates.
      const [readyGlb] = await db
        .select({ id: modelFile.id })
        .from(modelFile)
        .where(
          and(
            eq(modelFile.modelId, current.id),
            eq(modelFile.kind, "glb"),
            eq(modelFile.status, "ready"),
          ),
        );
      if (!readyGlb) {
        await db
          .update(model)
          .set({ status: "processing" })
          .where(eq(model.id, current.id));
      }
    }
  }
  await audit(db, actor, "upload.complete", "upload", uploadId);
  await deps.enqueue(
    "validate-upload",
    { modelId: current.id, uploadId, target },
    { singletonKey: uploadId },
  );
  return { status: "processing" };
}

/**
 * Makes a validated pending file the ready file of its model and kind. In one
 * transaction it deletes the old ready row and marks the given row ready. It
 * returns the old storage key, so the caller can delete that object. Download
 * events of the old row move to the new row, so the history stays. When
 * `expectedStorageKey` is given, the row must still be pending with that key,
 * else the call throws `conflict`.
 */
export async function promoteValidatedFile(
  db: Db,
  fileId: string,
  expectedStorageKey?: string,
): Promise<{ replacedStorageKey: string | null }> {
  return db.transaction(async (tx) => {
    const [file] = await tx
      .select()
      .from(modelFile)
      .where(eq(modelFile.id, fileId));
    if (!file) throw new AppError("not_found", "File not found");
    await tx
      .select({ id: model.id })
      .from(model)
      .where(eq(model.id, file.modelId))
      .for("update");
    const [old] = await tx
      .select()
      .from(modelFile)
      .where(
        and(
          eq(modelFile.modelId, file.modelId),
          eq(modelFile.kind, file.kind),
          eq(modelFile.status, "ready"),
          ne(modelFile.id, file.id),
        ),
      );
    if (old) {
      await tx
        .update(downloadEvent)
        .set({ fileId: file.id })
        .where(eq(downloadEvent.fileId, old.id));
      await tx.delete(modelFile).where(eq(modelFile.id, old.id));
    }
    // A new createUpload can reuse this row and change its storage key while the
    // worker validates. The key check then fails, and the transaction rolls back.
    const [claimed] = await tx
      .update(modelFile)
      .set({ status: "ready" })
      .where(
        and(
          eq(modelFile.id, file.id),
          eq(modelFile.status, "pending"),
          expectedStorageKey === undefined
            ? undefined
            : eq(modelFile.storageKey, expectedStorageKey),
        ),
      )
      .returning({ id: modelFile.id });
    if (!claimed) {
      throw new AppError("conflict", "The file changed during validation");
    }
    return { replacedStorageKey: old?.storageKey ?? null };
  });
}

export type UploadStatus = {
  status: "pending" | "ready" | "rejected";
  kind: CreateUploadInput["kind"];
  role: "reference" | "gallery" | "thumbnail" | null;
  validationReport: unknown;
};

/** Reads the state of one upload for the owner or an admin. It returns no storage key. */
export async function getUploadStatus(
  db: Db,
  actor: Actor,
  modelIdOrSlug: string,
  uploadId: string,
): Promise<UploadStatus> {
  const current = await loadManagedModel(db, actor, modelIdOrSlug);
  if (!UUID.test(uploadId)) throw new AppError("not_found", "Upload not found");
  const [file] = await db
    .select({
      status: modelFile.status,
      kind: modelFile.kind,
      validationReport: modelFile.validationReport,
    })
    .from(modelFile)
    .where(and(eq(modelFile.id, uploadId), eq(modelFile.modelId, current.id)));
  if (file) return { ...file, role: null };
  const [media] = await db
    .select({ status: modelMedia.status, role: modelMedia.role })
    .from(modelMedia)
    .where(
      and(eq(modelMedia.id, uploadId), eq(modelMedia.modelId, current.id)),
    );
  if (!media) throw new AppError("not_found", "Upload not found");
  return { ...media, kind: "image", validationReport: null };
}
