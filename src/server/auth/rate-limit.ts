import { AppError } from "@/server/services/errors";

export type RateLimitBucket =
  | "search_anon"
  | "upload"
  | "download"
  | "request"
  | "requestUpdate"
  | "requestUpload"
  | "ownerWrite"
  | "kitWrite"
  | "collectionWrite"
  | "report";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const LIMITS: Record<RateLimitBucket, { max: number; windowMs: number }> = {
  search_anon: { max: 30, windowMs: MINUTE },
  upload: { max: 60, windowMs: HOUR },
  download: { max: 120, windowMs: HOUR },
  request: { max: 30, windowMs: HOUR },
  requestUpdate: { max: 60, windowMs: HOUR },
  requestUpload: { max: 60, windowMs: HOUR },
  ownerWrite: { max: 120, windowMs: HOUR },
  kitWrite: { max: 120, windowMs: HOUR },
  collectionWrite: { max: 120, windowMs: HOUR },
  report: { max: 20, windowMs: HOUR },
};

/** Hard cap on stored keys. The least recently used key is evicted first. */
const MAX_KEYS = 10_000;

/** Call times per key. A Map iterates in insertion order, so the first key is the oldest. */
const hits = new Map<string, number[]>();

/** In-memory sliding window. Throws `rate_limited` when the window holds the maximum. */
export function checkRateLimit(bucket: RateLimitBucket, key: string): void {
  const { max, windowMs } = LIMITS[bucket];
  const id = `${bucket}:${key}`;
  const now = Date.now();
  const times = hits.get(id) ?? [];
  hits.delete(id);
  while (times.length > 0 && times[0] <= now - windowMs) times.shift();
  const allowed = times.length < max;
  if (allowed) times.push(now);
  if (times.length > 0) {
    hits.set(id, times);
    if (hits.size > MAX_KEYS) {
      const oldest = hits.keys().next().value;
      if (oldest !== undefined) hits.delete(oldest);
    }
  }
  if (!allowed) {
    throw new AppError("rate_limited", "Too many requests. Try again later.");
  }
}
