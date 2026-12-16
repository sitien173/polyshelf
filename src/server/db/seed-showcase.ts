import { readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { enqueue, getBoss } from "../queue/boss";
import { completeUpload, createUpload, safeFilename } from "../services/files";
import { createModel } from "../services/models";
import { type CreateUploadInput, createModelInput } from "../services/schemas";
import { getStorage } from "../storage/s3";
import { createDb, type Db } from "./client";
import { model, user } from "./schema";
import { seedCategories } from "./seed";
import { DEMO_ACTOR, DEMO_USER } from "./seed-demo";

/** One entry of <dir>/demo.json. File names are relative to <dir>. */
const manifestSchema = z.array(
  createModelInput.extend({
    glb: z.string().min(1),
    images: z.array(z.string().min(1)).default([]),
  }),
);

const CONTENT_TYPES: Record<string, string> = {
  ".glb": "model/gltf-binary",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

/**
 * Uploads one file through the same service calls as the web form. The worker
 * validates it, renders the thumbnail, and embeds the model.
 */
async function upload(
  db: Db,
  modelId: string,
  path: string,
  input: Pick<CreateUploadInput, "kind" | "role">,
): Promise<void> {
  const storage = getStorage();
  const filename = path.split("/").pop() ?? path;
  const contentType = CONTENT_TYPES[extname(filename).toLowerCase()];
  if (!contentType) throw new Error(`Unsupported file type: ${filename}`);
  const { uploadId } = await createUpload(db, storage, DEMO_ACTOR, modelId, {
    ...input,
    filename,
    sizeBytes: statSync(path).size,
    contentType,
  });
  const key = `staging/${modelId}/${uploadId}/${safeFilename(filename)}`;
  await storage.put(key, readFileSync(path), contentType);
  await completeUpload(db, storage, DEMO_ACTOR, modelId, uploadId, {
    enqueue,
  });
}

/** Creates the models in <dir>/demo.json. A model whose title exists is skipped. */
export async function seedShowcase(db: Db, dir: string): Promise<void> {
  const entries = manifestSchema.parse(
    JSON.parse(readFileSync(join(dir, "demo.json"), "utf8")),
  );
  await seedCategories(db);
  await db.insert(user).values(DEMO_USER).onConflictDoNothing();
  for (const { glb, images, ...fields } of entries) {
    const [existing] = await db
      .select({ id: model.id })
      .from(model)
      .where(
        and(
          eq(model.ownerId, DEMO_USER.id),
          eq(model.title, fields.title),
          isNull(model.deletedAt),
        ),
      );
    if (existing) {
      console.log(`skip ${fields.title}: it exists`);
      continue;
    }
    const created = await createModel(db, DEMO_ACTOR, fields);
    await upload(db, created.id, join(dir, glb), { kind: "glb" });
    for (const image of images) {
      await upload(db, created.id, join(dir, image), {
        kind: "image",
        role: "reference",
      });
    }
    console.log(`queued ${fields.title}`);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const url = process.env.DATABASE_URL;
  const dir = process.argv[2];
  if (!url) throw new Error("DATABASE_URL is not set");
  if (!dir) throw new Error("Usage: seed-showcase <dir with demo.json>");
  const { db, close } = createDb(url);
  seedShowcase(db, dir)
    .then(async () => {
      await (await getBoss()).stop({ graceful: true });
      await close();
    })
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
