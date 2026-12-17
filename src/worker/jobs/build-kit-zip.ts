import { createHash, randomUUID } from "node:crypto";
import { pipeline, type Readable, Transform } from "node:stream";
import { and, eq, isNull } from "drizzle-orm";
import { ZipFile } from "yazl";
import { getEnv } from "@/lib/env";
import type { Db } from "@/server/db/client";
import { kit } from "@/server/db/schema";
import { logger } from "@/server/observability/logger";
import type { Enqueue } from "@/server/queue/boss";
import {
  KIT_ZIP_FORMAT,
  type KitBuildMember,
  loadKitState,
  MAX_KIT_MEMBERS,
} from "@/server/services/kit-zip";
import type { Storage } from "@/server/storage/s3";

const OLD_ZIP_GRACE_SECONDS = 60 * 60;
// A fixed time on each entry, so equal inputs give equal bytes. The DOS field only, because the extra time field would add the host time zone.
const ENTRY_OPTIONS = {
  compress: false,
  mtime: new Date(1980, 0, 1),
  forceDosTimestamp: true,
};

type Deps = { db: Db; storage: Storage; enqueue: Enqueue };

function licensesText(title: string, members: KitBuildMember[]): string {
  const lines = [`Licenses of the models in the kit "${title}"`, ""];
  for (const m of members) {
    lines.push(
      `${m.title}`,
      `  Folder: ${m.folder}/`,
      `  License: ${m.license}`,
    );
  }
  return `${lines.join("\n")}\n`;
}

function manifest(title: string, members: KitBuildMember[]): string {
  return JSON.stringify(
    {
      format: KIT_ZIP_FORMAT,
      kit: { title },
      models: members.map((m) => ({
        id: m.modelId,
        title: m.title,
        license: m.license,
        folder: m.folder,
        files: m.files.map((f) => ({
          path: f.path,
          kind: f.kind,
          sizeBytes: f.sizeBytes,
          sha256: f.sha256,
        })),
      })),
    },
    null,
    2,
  );
}

/**
 * Streams every file from storage into a ZIP and the ZIP back to storage.
 * The ZIP entries run one after the other, so one file is open at a time.
 * Each stage pulls only when the next stage takes data, so no file loads into memory.
 */
async function uploadZip(
  storage: Storage,
  key: string,
  title: string,
  members: KitBuildMember[],
): Promise<{ sizeBytes: number; sha256: string }> {
  const zip = new ZipFile();
  const hash = createHash("sha256");
  let sizeBytes = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      hash.update(chunk);
      sizeBytes += chunk.length;
      done(null, chunk);
    },
  });
  let open: Readable | undefined;
  // yazl does not pass errors of its input streams on, so every error ends the counter.
  zip.on("error", (error) => counter.destroy(error));
  pipeline(zip.outputStream, counter, (error) => {
    if (error) open?.destroy();
  });

  zip.addBuffer(
    Buffer.from(licensesText(title, members)),
    "LICENSES.txt",
    ENTRY_OPTIONS,
  );
  zip.addBuffer(
    Buffer.from(manifest(title, members)),
    "manifest.json",
    ENTRY_OPTIONS,
  );
  for (const file of members.flatMap((m) => m.files)) {
    // Stored mode: GLB files and images are compressed already.
    zip.addReadStreamLazy(file.path, ENTRY_OPTIONS, (done) => {
      storage.getStream(file.storageKey).then(
        (stream) => {
          open = stream;
          stream.on("error", (error) => counter.destroy(error));
          done(null, stream);
        },
        (error) => done(error, undefined as never),
      );
    });
  }
  zip.end();

  await storage.putStream(key, counter, "application/zip");
  return { sizeBytes, sha256: hash.digest("hex") };
}

/**
 * Builds the ZIP of one kit when the stored hash is not the hash of the members now.
 * A kit over a limit ends in `failed` with a reason. A storage error throws, so
 * pg-boss retries the job. The old ZIP stays for 1 hour, so a link that was handed out still works.
 */
export async function buildKitZip(
  { db, storage, enqueue }: Deps,
  { kitId }: { kitId: string },
): Promise<void> {
  // The same snapshot rule as the download, so both sides agree on the hash.
  const snapshot = await db.transaction(
    async (tx) => {
      const [found] = await tx
        .select()
        .from(kit)
        .where(and(eq(kit.id, kitId), isNull(kit.deletedAt)));
      return found ? { row: found, ...(await loadKitState(tx, found)) } : null;
    },
    { isolationLevel: "repeatable read" },
  );
  if (!snapshot) return;
  const { row, members, hash, rowCount } = snapshot;

  const maxBytes = getEnv().MAX_KIT_ZIP_BYTES;
  const totalBytes = members.reduce(
    (sum, m) => sum + m.files.reduce((s, f) => s + f.sizeBytes, 0),
    0,
  );
  let failure: string | null = null;
  if (rowCount > MAX_KIT_MEMBERS) {
    failure = `The kit has ${rowCount} models. The limit is ${MAX_KIT_MEMBERS}.`;
  } else if (totalBytes > maxBytes) {
    failure = `The files have ${totalBytes} bytes in total. The limit is ${maxBytes} bytes.`;
  }

  // The stored state is current when it holds the same hash and the same outcome.
  if (failure) {
    if (
      row.zipStatus === "failed" &&
      row.zipHash === hash &&
      row.zipError === failure
    ) {
      return;
    }
  } else if (row.zipStatus === "ready" && row.zipHash === hash) {
    return;
  }

  const scope = and(eq(kit.id, kitId), isNull(kit.deletedAt));
  let newKey: string | null = null;
  if (failure) {
    logger.info({ kitId, reason: failure }, "kit zip over limit");
    await db
      .update(kit)
      .set({
        zipStatus: "failed",
        zipHash: hash,
        zipError: failure,
        zipKey: null,
        zipSizeBytes: null,
        zipSha256: null,
      })
      .where(scope);
  } else {
    // A new key for each build, so a late removal job of an old key never hits this object.
    newKey = `kits/${kitId}/${hash}-${randomUUID()}.zip`;
    const built = await uploadZip(storage, newKey, row.title, members);
    await db
      .update(kit)
      .set({
        zipStatus: "ready",
        zipHash: hash,
        zipError: null,
        zipKey: newKey,
        zipSizeBytes: built.sizeBytes,
        zipSha256: built.sha256,
      })
      .where(scope);
  }
  if (row.zipKey && row.zipKey !== newKey) {
    await enqueue(
      "remove-kit-zip",
      { key: row.zipKey },
      { startAfter: OLD_ZIP_GRACE_SECONDS },
    );
  }
}

/** Removes an old kit ZIP. The key stays when a kit row still points to it. */
export async function removeKitZip(
  { db, storage }: Pick<Deps, "db" | "storage">,
  { key }: { key: string },
): Promise<void> {
  if (!key.startsWith("kits/")) return;
  const [inUse] = await db
    .select({ id: kit.id })
    .from(kit)
    .where(eq(kit.zipKey, key));
  if (!inUse) await storage.remove(key);
}
