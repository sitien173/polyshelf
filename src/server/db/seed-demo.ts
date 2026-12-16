import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { and, eq, isNull, ne } from "drizzle-orm";
import { embedModel } from "@/worker/jobs/embed-model";
import { validateUpload } from "@/worker/jobs/validate-upload";
import { createModel, updateModel } from "../services/models";
import type { Actor } from "../services/types";
import { getStorage } from "../storage/s3";
import { createDb, type Db } from "./client";
import { model, modelFile, user } from "./schema";
import { seedCategories } from "./seed";

export const DEMO_USER = {
  id: "demo-user",
  email: "demo@example.invalid",
  name: "Demo Creator",
};

type Demo = {
  title: string;
  description: string;
  tags: string[];
  prompt: string;
  category: string;
  fixture: "cube.glb" | "chair.glb";
};

const DEMOS: Demo[] = [
  {
    title: "Cute Reindeer with Red Scarf",
    description:
      "A cute reindeer figurine wearing a cozy red scarf with a golden bell, standing on a snowy base with pinecones and holly. Warm Christmas character with detailed fur texture.",
    tags: [
      "creatures & animals",
      "rendering_realistic",
      "reindeer",
      "christmas",
      "cuteanimal",
    ],
    prompt:
      "A small brown reindeer with large antlers wearing a thick red knitted scarf with a gold bell attached, standing on a snowy ground decorated with pine branches and pinecones.",
    category: "Animal",
    fixture: "cube.glb",
  },
  {
    title: "Simple Wooden Chair",
    description: "A plain wooden chair with a straight back and four legs.",
    tags: ["chair", "wood", "interior"],
    prompt:
      "A simple wooden chair with a flat seat, a straight back, and four square legs.",
    category: "Furniture",
    fixture: "chair.glb",
  },
  {
    title: "Low Poly Crate",
    description: "A small storage crate with sharp edges for game scenes.",
    tags: ["crate", "low-poly", "game-asset"],
    prompt: "A low poly wooden storage crate with a square shape.",
    category: "Props",
    fixture: "cube.glb",
  },
  {
    title: "Kitchen Stool",
    description: "A tall stool for a kitchen counter.",
    tags: ["stool", "kitchen", "interior"],
    prompt: "A tall kitchen stool with a round seat and four straight legs.",
    category: "Furniture",
    fixture: "chair.glb",
  },
  {
    title: "Wrapped Gift Box",
    description: "A square gift box with a ribbon, ready for the holidays.",
    tags: ["christmas", "gift", "holiday"],
    prompt: "A square gift box with a red ribbon and a bow on the top.",
    category: "Props",
    fixture: "cube.glb",
  },
  {
    title: "Garden Bench",
    description: "A seat for a park or a garden.",
    tags: ["bench", "garden", "outdoor"],
    prompt:
      "A wide garden bench with a back and a flat seat, made of weathered wood.",
    category: "Nature",
    fixture: "chair.glb",
  },
];

function fixture(name: string): Buffer {
  return readFileSync(
    fileURLToPath(new URL(`./demo-assets/${name}`, import.meta.url)),
  );
}

async function embedQuietly(
  db: Db,
  modelId: string,
  title: string,
): Promise<void> {
  try {
    await embedModel({ modelId }, db);
  } catch (error) {
    console.error("Could not embed", title, (error as Error).message);
  }
}

async function seedOne(db: Db, actor: Actor, demo: Demo): Promise<void> {
  const [existing] = await db
    .select({ id: model.id })
    .from(model)
    .where(
      and(
        eq(model.ownerId, actor.userId),
        eq(model.title, demo.title),
        isNull(model.deletedAt),
      ),
    );
  if (existing) {
    // A re-run brings the text and tags of an existing demo model up to date.
    await updateModel(
      db,
      actor,
      existing.id,
      { description: demo.description, tags: demo.tags, prompt: demo.prompt },
      { enqueue: async () => {} },
    );
    const [ready] = await db
      .select({ id: modelFile.id })
      .from(modelFile)
      .where(
        and(
          eq(modelFile.modelId, existing.id),
          eq(modelFile.kind, "glb"),
          eq(modelFile.status, "ready"),
        ),
      );
    if (ready) {
      await embedQuietly(db, existing.id, demo.title);
      return;
    }
    // A failed earlier run can leave an open GLB row, and one row per kind is allowed.
    await db
      .delete(modelFile)
      .where(
        and(
          eq(modelFile.modelId, existing.id),
          eq(modelFile.kind, "glb"),
          ne(modelFile.status, "ready"),
        ),
      );
  }

  const created =
    existing ??
    (await createModel(db, actor, {
      title: demo.title,
      description: demo.description,
      tags: demo.tags,
      prompt: demo.prompt,
      category: demo.category,
    }));
  const body = fixture(demo.fixture);
  const fileId = randomUUID();
  const stagingKey = `staging/${created.id}/${fileId}/${demo.fixture}`;
  const storage = getStorage();
  await storage.put(stagingKey, body, "model/gltf-binary");
  await db.insert(modelFile).values({
    id: fileId,
    modelId: created.id,
    kind: "glb",
    storageKey: stagingKey,
    sizeBytes: body.length,
    originalName: demo.fixture,
    status: "pending",
  });
  // Validation runs inline, so the seed needs no worker. The no-op queue skips
  // the thumbnail and embedding jobs, and the embedding runs below.
  await validateUpload(
    { db, storage, enqueue: async () => {} },
    { modelId: created.id, uploadId: fileId, target: "file" },
  );
  await embedQuietly(db, created.id, demo.title);
}

export const DEMO_ACTOR: Actor = {
  userId: DEMO_USER.id,
  role: "user",
  apiKeyId: null,
  permission: "read+write",
  channel: "web",
};

/** Creates 6 public demo models. A second run adds nothing. */
export async function seedDemo(db: Db): Promise<void> {
  await seedCategories(db);
  await db.insert(user).values(DEMO_USER).onConflictDoNothing();
  for (const demo of DEMOS) await seedOne(db, DEMO_ACTOR, demo);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const { db, close } = createDb(url);
  seedDemo(db)
    .then(close)
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
