import pg from "pg";
import { describe, expect, it } from "vitest";
import { category } from "@/server/db/schema";
import { seedCategories } from "@/server/db/seed";
import { setupTestDb } from "./helpers/db";

const ctx = setupTestDb();

async function rows<T extends pg.QueryResultRow>(
  sql: string,
  params: unknown[] = [],
) {
  const client = new pg.Client({ connectionString: ctx.url });
  await client.connect();
  try {
    return (await client.query<T>(sql, params)).rows;
  } finally {
    await client.end();
  }
}

const TABLES = [
  "user",
  "session",
  "account",
  "verification",
  "apikey",
  "category",
  "tag",
  "model",
  "model_tag",
  "model_file",
  "model_media",
  "model_embedding",
  "model_request",
  "model_report",
  "download_event",
  "audit_log",
];

describe("migrations", () => {
  it("create all tables", async () => {
    const found = await rows<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public'",
    );
    const names = found.map((r) => r.table_name);
    for (const t of TABLES) expect(names).toContain(t);
  });

  it("create the vector and pg_trgm extensions", async () => {
    const found = await rows<{ extname: string }>(
      "select extname from pg_extension",
    );
    const names = found.map((r) => r.extname);
    expect(names).toContain("vector");
    expect(names).toContain("pg_trgm");
  });

  it("create the search, trigram, and HNSW indexes", async () => {
    const found = await rows<{ indexname: string; indexdef: string }>(
      "select indexname, indexdef from pg_indexes where schemaname = 'public'",
    );
    const def = (name: string) =>
      found.find((r) => r.indexname === name)?.indexdef ?? "";
    expect(def("model_search_tsv_idx")).toContain("USING gin (search_tsv)");
    expect(def("model_title_trgm_idx")).toContain("gin_trgm_ops");
    expect(def("model_embedding_hnsw_idx")).toMatch(
      /USING hnsw \(embedding vector_cosine_ops\)/,
    );
  });

  it("weights search_tsv and leaves notes out", async () => {
    const [u] = await rows<{ id: string }>(
      "insert into \"user\" (id, name, email) values ('u1', 'U', 'u1@example.test') returning id",
    );
    await rows(
      "insert into model (slug, owner_id, title, description, prompt, notes, tags_text) values ('m1', $1, 'alpha', 'gamma', 'delta', 'secretnote', 'beta')",
      [u.id],
    );
    const [r] = await rows<{ tsv: string }>(
      "select search_tsv::text as tsv from model where slug = 'm1'",
    );
    expect(r.tsv).toContain("'alpha':1A");
    expect(r.tsv).toContain("'beta':2B");
    expect(r.tsv).toContain("'gamma':3C");
    expect(r.tsv).toMatch(/'delta':4( |$)/);
    expect(r.tsv).not.toContain("secretnote");
  });

  it("default the model license to cc-by-4.0", async () => {
    const [m] = await rows<{ license: string }>(
      "select license from model where slug = 'm1'",
    );
    expect(m.license).toBe("cc-by-4.0");
  });

  it("allow one ready file per model and kind, and many pending files", async () => {
    const [m] = await rows<{ id: string }>(
      "select id from model where slug = 'm1'",
    );
    await rows(
      "insert into model_file (model_id, kind, storage_key, status) values ($1, 'glb', 'k1', 'ready')",
      [m.id],
    );
    await expect(
      rows(
        "insert into model_file (model_id, kind, storage_key, status) values ($1, 'glb', 'k2', 'ready')",
        [m.id],
      ),
    ).rejects.toThrow(/model_file_model_kind_uq/);
    await rows(
      "insert into model_file (model_id, kind, storage_key, status) values ($1, 'glb', 'k3', 'pending')",
      [m.id],
    );
    await rows(
      "insert into model_file (model_id, kind, storage_key, status) values ($1, 'glb', 'k4', 'pending')",
      [m.id],
    );
  });

  it("store a size on media rows", async () => {
    const found = await rows<{ column_name: string }>(
      "select column_name from information_schema.columns where table_name = 'model_media'",
    );
    expect(found.map((r) => r.column_name)).toContain("size_bytes");
  });
});

describe("seedCategories", () => {
  it("leaves exactly 12 categories after two runs", async () => {
    await seedCategories(ctx.db);
    await seedCategories(ctx.db);
    const all = await ctx.db.select().from(category);
    expect(all).toHaveLength(12);
  });
});
