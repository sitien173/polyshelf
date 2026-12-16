import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildEmbeddingText,
  contentHash,
  EMBED_DIM,
  embedTexts,
  getQueryEmbedding,
  resetEmbeddingState,
} from "@/server/services/embeddings";

const KEY = "fake-voyage-key-for-tests";
const vector = (seed: number) =>
  Array.from({ length: EMBED_DIM }, (_, i) => (i === seed ? 1 : 0));

function okResponse(vectors: number[][]) {
  return new Response(
    JSON.stringify({
      object: "list",
      data: vectors.map((embedding, index) => ({
        object: "embedding",
        embedding,
        index,
      })),
      model: "voyage-4",
      usage: { total_tokens: 1 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("VOYAGE_API_KEY", KEY);
  fetchMock.mockReset();
  resetEmbeddingState();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("buildEmbeddingText", () => {
  it("holds title, description, tags, and prompt, and never notes", () => {
    const text = buildEmbeddingText({
      title: "Cute Reindeer",
      description: "A small deer",
      tags: ["christmas", "animal"],
      prompt: "A reindeer with a scarf",
      // Extra field: a caller that passes a whole row must not leak notes.
      ...({ notes: "SECRET-NOTES-VALUE" } as object),
    });
    expect(text).toContain("Cute Reindeer");
    expect(text).toContain("A small deer");
    expect(text).toContain("christmas");
    expect(text).toContain("A reindeer with a scarf");
    expect(text).not.toContain("SECRET-NOTES-VALUE");
  });

  it("skips empty and null fields", () => {
    expect(
      buildEmbeddingText({
        title: "Chair",
        description: null,
        tags: [],
        prompt: "",
      }),
    ).toBe("Chair");
  });
});

describe("contentHash", () => {
  it("returns the SHA-256 hex digest", () => {
    expect(contentHash("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("embedTexts", () => {
  it("posts the documented body and returns vectors in input order", async () => {
    fetchMock.mockResolvedValueOnce(okResponse([vector(1), vector(2)]));
    const out = await embedTexts(["a", "b"], "document");
    expect(out).toEqual([vector(1), vector(2)]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.voyageai.com/v1/embeddings");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init?.body as string)).toEqual({
      input: ["a", "b"],
      model: "voyage-4",
      input_type: "document",
      output_dimension: 1024,
    });
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${KEY}`);
  });

  it("passes an abort signal for the timeout", async () => {
    fetchMock.mockResolvedValueOnce(okResponse([vector(0)]));
    await embedTexts(["a"], "query", { timeoutMs: 2000 });
    expect(fetchMock.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("throws without the key in the message when Voyage fails", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(`bad key ${KEY}`, { status: 401 }),
    );
    const error = await embedTexts(["a"], "document").catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    expect(String(error.message)).toContain("401");
    expect(String(error.message)).not.toContain(KEY);
  });

  it("throws when the vector length is wrong", async () => {
    fetchMock.mockResolvedValueOnce(okResponse([[1, 2, 3]]));
    await expect(embedTexts(["a"], "document")).rejects.toThrow();
  });

  it("throws when the key is missing", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    await expect(embedTexts(["a"], "document")).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("getQueryEmbedding", () => {
  it("returns null without the key and does not call fetch", async () => {
    vi.stubEnv("VOYAGE_API_KEY", "");
    expect(await getQueryEmbedding("deer")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("caches by normalized text", async () => {
    fetchMock.mockResolvedValue(okResponse([vector(3)]));
    expect(await getQueryEmbedding("Christmas  Deer")).toEqual(vector(3));
    expect(await getQueryEmbedding("  christmas deer ")).toEqual(vector(3));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      JSON.parse(fetchMock.mock.calls[0][1]?.body as string),
    ).toMatchObject({ input: ["christmas deer"], input_type: "query" });
  });

  it("keeps at most 500 entries", async () => {
    fetchMock.mockImplementation(async () => okResponse([vector(0)]));
    for (let i = 0; i < 501; i++) await getQueryEmbedding(`query ${i}`);
    expect(fetchMock).toHaveBeenCalledTimes(501);
    await getQueryEmbedding("query 0");
    expect(fetchMock).toHaveBeenCalledTimes(502);
    await getQueryEmbedding("query 500");
    expect(fetchMock).toHaveBeenCalledTimes(502);
  });

  it("returns null on failure", async () => {
    fetchMock.mockRejectedValueOnce(new Error("network down"));
    expect(await getQueryEmbedding("deer")).toBeNull();
  });

  it("opens the breaker after 3 failures and closes it after 60 seconds", async () => {
    vi.useFakeTimers();
    fetchMock.mockRejectedValue(new Error("down"));
    for (let i = 0; i < 3; i++) await getQueryEmbedding(`q${i}`);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(await getQueryEmbedding("q4")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);

    vi.advanceTimersByTime(60_001);
    fetchMock.mockResolvedValue(okResponse([vector(5)]));
    expect(await getQueryEmbedding("q5")).toEqual(vector(5));
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("does not open the breaker on 2 failures and a success", async () => {
    fetchMock
      .mockRejectedValueOnce(new Error("down"))
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(okResponse([vector(1)]))
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(okResponse([vector(2)]));
    await getQueryEmbedding("a");
    await getQueryEmbedding("b");
    await getQueryEmbedding("c");
    await getQueryEmbedding("d");
    expect(await getQueryEmbedding("e")).toEqual(vector(2));
  });
});
