import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { enqueue, getBoss } from "@/server/queue/boss";
import { setupTestDb } from "./helpers/db";

const ctx = setupTestDb();

async function countJobs(name: string, key: string): Promise<number> {
  const client = new pg.Client({ connectionString: ctx.url });
  await client.connect();
  try {
    const result = await client.query(
      "select count(*)::int as n from pgboss.job where name = $1 and singleton_key = $2",
      [name, key],
    );
    return result.rows[0].n;
  } finally {
    await client.end();
  }
}

afterAll(async () => {
  await (await getBoss()).stop({ graceful: false });
});

describe("enqueue", () => {
  it("keeps one queued embed-model job for one singletonKey", async () => {
    process.env.DATABASE_URL = ctx.url;
    const modelId = "11111111-1111-4111-8111-111111111111";
    await enqueue("embed-model", { modelId }, { singletonKey: modelId });
    await enqueue("embed-model", { modelId }, { singletonKey: modelId });
    expect(await countJobs("embed-model", modelId)).toBe(1);
  });

  it("keeps one queued validate-upload job for one singletonKey", async () => {
    const uploadId = "22222222-2222-4222-8222-222222222222";
    const payload = {
      modelId: "11111111-1111-4111-8111-111111111111",
      uploadId,
      target: "file" as const,
    };
    await enqueue("validate-upload", payload, { singletonKey: uploadId });
    await enqueue("validate-upload", payload, { singletonKey: uploadId });
    expect(await countJobs("validate-upload", uploadId)).toBe(1);
  });

  it("queues different keys separately", async () => {
    await enqueue("embed-model", { modelId: "a" }, { singletonKey: "a" });
    await enqueue("embed-model", { modelId: "b" }, { singletonKey: "b" });
    expect(await countJobs("embed-model", "a")).toBe(1);
    expect(await countJobs("embed-model", "b")).toBe(1);
  });
});
