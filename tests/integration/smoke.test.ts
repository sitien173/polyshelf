import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { loadTestEnv } from "../../env-test";

describe("test database", () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  afterAll(() => pool.end());

  it("uses DATABASE_URL from .env.test over the host value", () => {
    expect(process.env.DATABASE_URL).toBe(loadTestEnv().DATABASE_URL);
  });

  it("sets VOYAGE_API_KEY to empty even when the host sets it", () => {
    expect(process.env.VOYAGE_API_KEY).toBe("");
  });

  it("runs select 1", async () => {
    const result = await pool.query("select 1 as one");
    expect(result.rows[0].one).toBe(1);
  });
});
