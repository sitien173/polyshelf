import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb } from "./client";

export async function runMigrations(url: string): Promise<void> {
  const { db, close } = createDb(url);
  try {
    await db.execute("CREATE EXTENSION IF NOT EXISTS vector");
    await db.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm");
    await migrate(db, {
      migrationsFolder: resolve(import.meta.dirname, "../../../drizzle"),
    });
  } finally {
    await close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  runMigrations(url).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
