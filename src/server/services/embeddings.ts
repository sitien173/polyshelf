import { createHash } from "node:crypto";

export const EMBED_MODEL = "voyage-4";
export const EMBED_DIM = 1024;

const ENDPOINT = "https://api.voyageai.com/v1/embeddings";
const DEFAULT_TIMEOUT_MS = 30_000;
const QUERY_TIMEOUT_MS = 2000;
const CACHE_SIZE = 500;
const BREAKER_FAILURES = 3;
const BREAKER_OPEN_MS = 60_000;

/** The text that goes to Voyage AI. It never holds notes. */
export function buildEmbeddingText(m: {
  title: string;
  description: string | null;
  tags: string[];
  prompt: string | null;
}): string {
  return [
    m.title,
    m.description,
    m.tags.length > 0 ? `Tags: ${m.tags.join(", ")}` : null,
    m.prompt,
  ]
    .filter((part): part is string => !!part?.trim())
    .map((part) => part.trim())
    .join("\n");
}

export function contentHash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function apiKey(): string | null {
  return process.env.VOYAGE_API_KEY || null;
}

/**
 * Calls Voyage AI. Error messages carry the HTTP status only, so the key and
 * the response body never reach a log.
 */
export async function embedTexts(
  texts: string[],
  inputType: "query" | "document",
  opts: { timeoutMs?: number } = {},
): Promise<number[][]> {
  const key = apiKey();
  if (!key) throw new Error("VOYAGE_API_KEY is not set");
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      input: texts,
      model: EMBED_MODEL,
      input_type: inputType,
      output_dimension: EMBED_DIM,
    }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Voyage AI request failed with status ${response.status}`);
  }
  const body = (await response.json()) as {
    data?: { embedding: number[]; index: number }[];
  };
  const data = [...(body.data ?? [])].sort((a, b) => a.index - b.index);
  if (
    data.length !== texts.length ||
    data.some((d) => d.embedding?.length !== EMBED_DIM)
  ) {
    throw new Error("Voyage AI returned an unexpected embedding shape");
  }
  return data.map((d) => d.embedding);
}

// A Map iterates in insertion order, so the first key is the least recently used.
const cache = new Map<string, number[]>();
let failures = 0;
let openUntil = 0;

export function resetEmbeddingState(): void {
  cache.clear();
  failures = 0;
  openUntil = 0;
}

function normalizeQuery(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Returns the query vector, or `null` when the key is missing or Voyage AI fails. */
export async function getQueryEmbedding(
  query: string,
): Promise<number[] | null> {
  if (!apiKey()) return null;
  const text = normalizeQuery(query);
  if (!text) return null;
  const hit = cache.get(text);
  if (hit) {
    cache.delete(text);
    cache.set(text, hit);
    return hit;
  }
  if (Date.now() < openUntil) return null;
  try {
    const [vector] = await embedTexts([text], "query", {
      timeoutMs: QUERY_TIMEOUT_MS,
    });
    failures = 0;
    cache.set(text, vector);
    if (cache.size > CACHE_SIZE) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    return vector;
  } catch (error) {
    failures++;
    if (failures >= BREAKER_FAILURES) {
      openUntil = Date.now() + BREAKER_OPEN_MS;
      failures = 0;
    }
    console.error("query embedding failed:", (error as Error).name);
    return null;
  }
}
