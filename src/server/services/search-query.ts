import { type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { AppError } from "./errors";

export type ParsedSearch = {
  /** A `to_tsquery` string built only from letters and digits, or `null` when nothing can match. */
  tsquery: string | null;
  /** The same query without the excluded terms, for `ts_headline`. `null` when no positive term exists. */
  headlineQuery: string | null;
  /** The excluded terms joined by OR, or `null`. A trigram match must not match this. */
  excludedQuery: string | null;
  /** The plain positive words for trigram matching. `null` when the query has a quote or OR, or fewer than 3 characters. */
  trigramText: string | null;
};

const NO_MATCH: ParsedSearch = {
  tsquery: null,
  headlineQuery: null,
  excludedQuery: null,
  trigramText: null,
};

const TRIGRAM_MIN = 3;
// A word starts with a letter or digit. Marks stay attached to their base, and a lone mark is no word.
const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu;
// A token is a quoted phrase or a run of characters that are not spaces or quotes.
const TOKEN = /(-?)(?:"([^"]*)"|([^\s"]+))/gu;

type Term = { text: string; negated: boolean; plainWord: boolean };

/**
 * Parses user input like `websearch_to_tsquery` does: quoted phrases, `-` exclusions, and `or`.
 * `&` binds tighter than `|` in a tsquery, as in `websearch_to_tsquery`, so each OR group is an AND list.
 * The last term gets a prefix match when it is a plain word, so a partial word finds the
 * full word. A word keeps only letters, marks, and digits, so no input can add a tsquery operator.
 */
export function parseSearchQuery(input: string): ParsedSearch {
  // A decomposed letter is one word after this step.
  const q = input.normalize("NFC");
  const groups: Term[][] = [[]];
  let quotedUsed = false;
  for (const match of q.matchAll(TOKEN)) {
    // A dash starts an exclusion only at the start of a token, not inside `low-poly`.
    const before = q[match.index - 1];
    const negated =
      match[1] === "-" && (before === undefined || /\s/.test(before));
    const quoted = match[2] !== undefined;
    const source = match[2] ?? match[3];
    if (!quoted && match[1] === "" && /^or$/i.test(source)) {
      // A leading or doubled `or` has nothing to join, so it is dropped.
      if (groups[groups.length - 1].length > 0) groups.push([]);
      continue;
    }
    const words = source.match(WORD) ?? [];
    if (words.length === 0) continue;
    const group = groups[groups.length - 1];
    if (quoted || negated) {
      quotedUsed ||= quoted;
      group.push({
        text: words.length === 1 ? words[0] : `(${words.join(" <-> ")})`,
        negated,
        plainWord: false,
      });
    } else {
      for (const word of words) {
        group.push({ text: word, negated: false, plainWord: true });
      }
    }
  }
  const terms = groups.flat();
  if (terms.length === 0) return NO_MATCH;
  const positive = terms.filter((t) => !t.negated);
  const negative = terms.filter((t) => t.negated);

  const last = terms[terms.length - 1];
  const show = (t: Term) =>
    t.negated
      ? `!${t.text}`
      : t === last && t.plainWord
        ? `${t.text}:*`
        : t.text;
  const render = (keep: (t: Term) => boolean) =>
    groups
      .map((g) => g.filter(keep).map(show).join(" & "))
      .filter(Boolean)
      .join(" | ");

  const exact = quotedUsed || groups.filter((g) => g.length > 0).length > 1;
  const trigramText = exact ? "" : positive.map((t) => t.text).join(" ");
  return {
    tsquery: render(() => true),
    headlineQuery: positive.length ? render((t) => !t.negated) : null,
    excludedQuery: negative.length
      ? negative.map((t) => t.text).join(" | ")
      : null,
    trigramText:
      trigramText.replaceAll(" ", "").length >= TRIGRAM_MIN
        ? trigramText
        : null,
  };
}

/** The most ranked ids that a search keeps. Paging reads from this list. */
export const SEARCH_CANDIDATES = 50;
export const SEARCH_DEFAULT_LIMIT = 20;
export const SEARCH_MAX_LIMIT = 50;

export type Highlighted = {
  snippet: string | null;
  highlights: [number, number][];
};

export function searchPageLimit(limit: number | undefined): number {
  return Math.min(Math.max(limit ?? SEARCH_DEFAULT_LIMIT, 1), SEARCH_MAX_LIMIT);
}

export function encodeSearchOffset(offset: number): string {
  return Buffer.from(JSON.stringify([offset])).toString("base64url");
}

export function decodeSearchOffset(cursor: string): number {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString());
    if (
      Array.isArray(parsed) &&
      Number.isInteger(parsed[0]) &&
      parsed[0] >= 0 &&
      parsed[0] <= 2 * SEARCH_CANDIDATES
    ) {
      return parsed[0];
    }
  } catch {
    // Falls through to the error below.
  }
  throw new AppError("invalid_input", "Invalid cursor");
}

// These control characters cannot occur in the text, so they mark a match safely.
const START = "\u0002";
const STOP = "\u0003";

/** The tsquery of a parsed search, as a bound parameter. */
export function tsqueryOf(tsquery: string): SQL {
  return sql`to_tsquery('polyshelf_simple', ${tsquery})`;
}

/** The rank of a match. Flag 1 divides by the document length, so a shorter title wins a tie. */
export function rankOf(vector: SQLWrapper, tsquery: string): SQL {
  return sql`ts_rank_cd(${vector}, ${tsqueryOf(tsquery)}, 1)`;
}

/** A `ts_headline` of one text column. The marks of the text itself are removed first. */
export function headlineOf(text: SQLWrapper, tsquery: string): SQL {
  return sql`ts_headline('polyshelf_simple', translate(${text}, ${START + STOP}, ''), ${tsqueryOf(tsquery)}, ${`StartSel=${START}, StopSel=${STOP}, MaxWords=30, MinWords=10, MaxFragments=1`})`;
}

/**
 * Picks the first headline that holds a match, in the order of the fields. It strips the
 * marks and returns the matched ranges as `[start, end)` indices of the plain snippet.
 */
export function pickHighlight(headlines: (string | null)[]): Highlighted {
  const marked = headlines.find((h) => h?.includes(START));
  if (!marked) return { snippet: null, highlights: [] };
  let snippet = "";
  let start = 0;
  const highlights: [number, number][] = [];
  for (const char of marked) {
    if (char === START) start = snippet.length;
    else if (char === STOP) highlights.push([start, snippet.length]);
    else snippet += char;
  }
  return { snippet, highlights };
}
