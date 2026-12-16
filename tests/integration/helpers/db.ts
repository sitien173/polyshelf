import { randomBytes } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll } from "vitest";
import { createDb, type Db } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";

export type TestDb = { db: Db; url: string };

/**
 * Creates a fresh migrated database for one test file and drops it after the file.
 * Call at the top level of a test file and read the result in tests.
 */
export function setupTestDb(): TestDb {
  const state = {} as TestDb;
  const adminUrl = process.env.DATABASE_URL;
  const dbName = `test_${randomBytes(6).toString("hex")}`;
  let close: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    if (!adminUrl) throw new Error("DATABASE_URL is not set");
    const admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    try {
      await admin.query(`CREATE DATABASE ${dbName}`);
    } finally {
      await admin.end();
    }
    const url = new URL(adminUrl);
    url.pathname = `/${dbName}`;
    state.url = url.toString();
    await runMigrations(state.url);
    const created = createDb(state.url);
    state.db = created.db;
    close = created.close;
  });

  afterAll(async () => {
    await close?.();
    if (!adminUrl) return;
    const admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    try {
      await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    } finally {
      await admin.end();
    }
  });

  return state;
}
