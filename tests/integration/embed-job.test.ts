import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { model, modelEmbedding } from "@/server/db/schema";
import {
  contentHash,
  EMBED_DIM,
  EMBED_MODEL,
  resetEmbeddingState,
} from "@/server/services/embeddings";
import { createModel, updateModel } from "@/server/services/models";
import type { Actor } from "@/server/services/types";
import { embedModel } from "@/worker/jobs/embed-model";
import { createTestUser } from "./helpers/auth";
import { setupTestDb } from "./helpers/db";

const ctx = setupTestDb();
const fetchMock = vi.fn<typeof fetch>();
const vec = (seed: number) =>
  Array.from({ length: EMBED_DIM }, (_, i) => (i === seed ? 1 : 0));

function voyageOk(seed: number) {
  return new Response(
    JSON.stringify({
      data: [{ object: "embedding", embedding: vec(seed), index: 0 }],
    }),
    { status: 200 },
  );
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("VOYAGE_API_KEY", "fake-voyage-key-for-tests");
  fetchMock.mockReset();
  resetEmbeddingState();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function makeModel(notes = "PRIVATE-NOTES-TEXT") {
  const owner = await createTestUser(ctx.db);
  const actor: Actor = {
    userId: owner.id,
    role: "user",
    apiKeyId: null,
    permission: "read+write",
    channel: "web",
  };
  const created = await createModel(ctx.db, actor, {
    title: "Cute Reindeer",
    description: "A small deer",
    tags: ["christmas", "animal"],
    prompt: "A reindeer with a scarf",
    notes,
  });
  return { actor, id: created.id };
}

const storedRow = async (id: string) =>
  (
    await ctx.db
      .select()
      .from(modelEmbedding)
      .where(eq(modelEmbedding.modelId, id))
  )[0];

describe("embed-model job", () => {
  it("stores the embedding and sends no notes to Voyage AI", async () => {
    const { id } = await makeModel();
    fetchMock.mockResolvedValueOnce(voyageOk(7));
    await embedModel({ modelId: id }, ctx.db);

    const row = await storedRow(id);
    expect(row).toBeDefined();
    expect(row.embedding).toEqual(vec(7));
    expect(row.embedModel).toBe(EMBED_MODEL);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    expect(body.input_type).toBe("document");
    expect(body.input[0]).toContain("Cute Reindeer");
    expect(body.input[0]).toContain("christmas");
    expect(JSON.stringify(body)).not.toContain("PRIVATE-NOTES-TEXT");
    expect(row.contentHash).toBe(contentHash(body.input[0]));
  });

  it("does not call Voyage AI again when the content hash is unchanged", async () => {
    const { id } = await makeModel();
    fetchMock.mockResolvedValue(voyageOk(1));
    await embedModel({ modelId: id }, ctx.db);
    await embedModel({ modelId: id }, ctx.db);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("ignores a change of notes", async () => {
    const { id, actor } = await makeModel();
    fetchMock.mockResolvedValue(voyageOk(1));
    await embedModel({ modelId: id }, ctx.db);
    await updateModel(
      ctx.db,
      actor,
      id,
      { notes: "new notes" },
      {
        enqueue: async () => {},
      },
    );
    await embedModel({ modelId: id }, ctx.db);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("embeds again and replaces the row when the text changes", async () => {
    const { id, actor } = await makeModel();
    fetchMock
      .mockResolvedValueOnce(voyageOk(1))
      .mockResolvedValueOnce(voyageOk(2));
    await embedModel({ modelId: id }, ctx.db);
    const first = await storedRow(id);
    await updateModel(
      ctx.db,
      actor,
      id,
      { title: "Moose" },
      {
        enqueue: async () => {},
      },
    );
    await embedModel({ modelId: id }, ctx.db);
    const second = await storedRow(id);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(second.embedding).toEqual(vec(2));
    expect(second.contentHash).not.toBe(first.contentHash);
  });

  it("throws on a Voyage AI failure so pg-boss retries", async () => {
    const { id } = await makeModel();
    fetchMock.mockResolvedValueOnce(new Response("no", { status: 503 }));
    await expect(embedModel({ modelId: id }, ctx.db)).rejects.toThrow("503");
    expect(await storedRow(id)).toBeUndefined();
  });

  it("does nothing without a key, for a deleted model, and for a missing model", async () => {
    const { id } = await makeModel();
    vi.stubEnv("VOYAGE_API_KEY", "");
    await embedModel({ modelId: id }, ctx.db);
    vi.stubEnv("VOYAGE_API_KEY", "fake-voyage-key-for-tests");
    await ctx.db
      .update(model)
      .set({ deletedAt: new Date() })
      .where(eq(model.id, id));
    await embedModel({ modelId: id }, ctx.db);
    await embedModel(
      { modelId: "00000000-0000-4000-8000-000000000000" },
      ctx.db,
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await storedRow(id)).toBeUndefined();
  });
});
