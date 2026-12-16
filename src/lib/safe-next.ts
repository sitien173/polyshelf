const BASE = "http://site.invalid";
// biome-ignore lint/suspicious/noControlCharactersInRegex: the check rejects control characters
const UNSAFE = /[\u0000-\u001f\u007f\\]/;
const MAX_DECODE_ROUNDS = 3;

/** True when the value, after each percent-decoding round, holds a control character, a backslash, or a leading "//". */
function hidesUnsafeText(value: string): boolean {
  let current = value;
  for (let round = 0; round <= MAX_DECODE_ROUNDS; round++) {
    if (UNSAFE.test(current) || current.startsWith("//")) return true;
    let decoded: string;
    try {
      decoded = decodeURIComponent(current);
    } catch {
      return true;
    }
    if (decoded === current) return false;
    current = decoded;
  }
  return true;
}

/**
 * Returns a same-site path with query and hash. Any other value, including an
 * absolute URL, a protocol-relative URL, or an encoded form of one, gives "/".
 */
export function safeNext(value: string | null | undefined): string {
  if (!value?.startsWith("/") || hidesUnsafeText(value)) return "/";
  try {
    const url = new URL(value, BASE);
    if (url.origin !== BASE) return "/";
    // Dot segments can leave a leading "//" after normalization.
    if (url.pathname.startsWith("//") || url.pathname.startsWith("/\\")) {
      return "/";
    }
    const normalized = url.pathname + url.search + url.hash;
    return hidesUnsafeText(normalized) ? "/" : normalized;
  } catch {
    return "/";
  }
}
