import { pathToFileURL } from "node:url";
import { createDb, type Db } from "./client";
import { category } from "./schema";

export const SEED_CATEGORIES: readonly string[] = [
  "Character",
  "Vehicle",
  "Animal",
  "Architecture",
  "Furniture",
  "Props",
  "Weapon",
  "Clothing",
  "Machine",
  "Food",
  "Nature",
  "Abstract",
];

export async function seedCategories(db: Db): Promise<void> {
  await db
    .insert(category)
    .values(SEED_CATEGORIES.map((name) => ({ slug: name.toLowerCase(), name })))
    .onConflictDoNothing({ target: category.slug });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const { db, close } = createDb(url);
  seedCategories(db)
    .then(close)
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
