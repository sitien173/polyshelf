import { createHash } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db, Tx } from "../db/client";
import { kitModel, model, modelFile } from "../db/schema";
import { safeFilename } from "./files";
import { visibleModelCondition } from "./visibility";

/**
 * Bump it when the layout or the text of the ZIP changes, so every cached ZIP builds again.
 * Version 2 sets a fixed time on each entry. Version 3 adds the over-limit flag to the hash.
 */
export const KIT_ZIP_FORMAT = 3;

export const MAX_KIT_MEMBERS = 50;

/**
 * Hashes every input that changes the ZIP: the format version, the kit title,
 * and for each member in order the model id, the files, the license, and the
 * title. The callers list a file as `kind:sha256`, because the kind sets its path.
 * JSON keeps the field borders exact. `overMemberLimit` is true when the kit has more
 * than 50 rows, hidden ones included. It changes the outcome from a ZIP to a failure,
 * so a stored result is stale when the flag changes.
 */
export function kitBuildHash(
  kit: { title: string },
  members: {
    modelId: string;
    title: string;
    license: string;
    fileShas: string[];
  }[],
  overMemberLimit = false,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        KIT_ZIP_FORMAT,
        kit.title,
        members.map((m) => [m.modelId, m.fileShas, m.license, m.title]),
        overMemberLimit,
      ]),
    )
    .digest("hex");
}

export type KitBuildFile = {
  kind: (typeof modelFile.$inferSelect)["kind"];
  storageKey: string;
  sizeBytes: number;
  sha256: string;
  /** The path inside the ZIP. */
  path: string;
};

export type KitBuildMember = {
  modelId: string;
  title: string;
  license: string;
  folder: string;
  files: KitBuildFile[];
};

const RESERVED_NAMES = ["licenses.txt", "manifest.json"];

/**
 * Loads the members that go into the ZIP, in kit order, with their ready files.
 * One cached ZIP serves every viewer, so it holds the members that an anonymous
 * viewer sees: ready, public, and not deleted.
 */
export async function loadKitBuildMembers(
  db: Db | Tx,
  kitId: string,
): Promise<KitBuildMember[]> {
  const rows = await db
    .select({
      modelId: model.id,
      title: model.title,
      license: model.license,
    })
    .from(kitModel)
    .innerJoin(model, eq(model.id, kitModel.modelId))
    .where(and(eq(kitModel.kitId, kitId), visibleModelCondition(null)))
    .orderBy(asc(kitModel.position));
  const files =
    rows.length === 0
      ? []
      : await db
          .select({
            modelId: modelFile.modelId,
            kind: modelFile.kind,
            storageKey: modelFile.storageKey,
            sizeBytes: modelFile.sizeBytes,
            sha256: modelFile.sha256,
          })
          .from(modelFile)
          .where(
            and(
              inArray(
                modelFile.modelId,
                rows.map((r) => r.modelId),
              ),
              eq(modelFile.status, "ready"),
            ),
          )
          .orderBy(asc(modelFile.kind));

  const used = new Set(RESERVED_NAMES);
  return rows.map((row) => {
    // A second member with the same title gets a numbered folder.
    const base = safeFilename(row.title);
    let folder = base;
    for (let n = 2; used.has(folder.toLowerCase()); n++) {
      folder = `${base}_${n}`;
    }
    used.add(folder.toLowerCase());
    return {
      ...row,
      folder,
      files: files
        .filter((f) => f.modelId === row.modelId)
        .map((f) => ({
          kind: f.kind,
          storageKey: f.storageKey,
          sizeBytes: f.sizeBytes ?? 0,
          sha256: f.sha256 ?? "",
          path: `${folder}/${folder}.${f.kind}`,
        })),
    };
  });
}

/** The hash of the ZIP that the members of a kit produce now. */
export function currentKitHash(
  kit: { title: string },
  members: KitBuildMember[],
  overMemberLimit: boolean,
): string {
  return kitBuildHash(
    kit,
    members.map((m) => ({
      modelId: m.modelId,
      title: m.title,
      license: m.license,
      fileShas: m.files.map((f) => `${f.kind}:${f.sha256}`),
    })),
    overMemberLimit,
  );
}

/**
 * Reads the members, the row count, and the hash of a kit. Call it inside one
 * REPEATABLE READ transaction, so the three values come from one snapshot.
 */
export async function loadKitState(
  db: Db | Tx,
  kitRow: { id: string; title: string },
) {
  const members = await loadKitBuildMembers(db, kitRow.id);
  const [{ rowCount }] = await db
    .select({ rowCount: sql<number>`count(*)`.mapWith(Number) })
    .from(kitModel)
    .where(eq(kitModel.kitId, kitRow.id));
  const over = rowCount > MAX_KIT_MEMBERS;
  return {
    members,
    rowCount,
    over,
    hash: currentKitHash(kitRow, members, over),
  };
}
