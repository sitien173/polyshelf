import { describe, expect, it } from "vitest";
import { parseSearchQuery } from "@/server/services/search-query";

describe("parseSearchQuery", () => {
  it("joins words with AND and adds a prefix to the last word", () => {
    expect(parseSearchQuery("red drone")).toMatchObject({
      tsquery: "red & drone:*",
      trigramText: "red drone",
    });
  });

  it("turns a quoted phrase into a followed-by group", () => {
    expect(parseSearchQuery('"low poly" tree').tsquery).toBe(
      "(low <-> poly) & tree:*",
    );
  });

  it("keeps a phrase without a prefix when it ends the query", () => {
    expect(parseSearchQuery('tree "low poly"').tsquery).toBe(
      "tree & (low <-> poly)",
    );
  });

  it("turns a dash before a word into an exclusion", () => {
    expect(parseSearchQuery("drone -toy").tsquery).toBe("drone & !toy");
    expect(parseSearchQuery('drone -"toy car"').tsquery).toBe(
      "drone & !(toy <-> car)",
    );
  });

  it("does not treat a dash inside a word as an exclusion", () => {
    expect(parseSearchQuery("low-poly").tsquery).toBe("low & poly:*");
  });

  it("keeps an exclusion-only query as a negation, with no positive terms", () => {
    expect(parseSearchQuery("-toy")).toEqual({
      tsquery: "!toy",
      headlineQuery: null,
      excludedQuery: "toy",
      trigramText: null,
    });
    expect(parseSearchQuery('-toy -"toy car"').tsquery).toBe(
      "!toy & !(toy <-> car)",
    );
  });

  it("turns OR into alternation and drops a stray OR", () => {
    expect(parseSearchQuery("castle OR drone").tsquery).toBe(
      "castle | drone:*",
    );
    expect(parseSearchQuery("castle or drone").tsquery).toBe(
      "castle | drone:*",
    );
    expect(parseSearchQuery("red castle OR drone").tsquery).toBe(
      "red & castle | drone:*",
    );
    expect(parseSearchQuery("or castle").tsquery).toBe("castle:*");
    expect(parseSearchQuery("castle OR").tsquery).toBe("castle:*");
    expect(parseSearchQuery("a or or b").tsquery).toBe("a | b:*");
    expect(parseSearchQuery('"or" castle').tsquery).toBe("or & castle:*");
  });

  it("gives no trigram text with a quoted phrase or OR", () => {
    expect(parseSearchQuery('"fire truck"').trigramText).toBeNull();
    expect(parseSearchQuery('drone -"toy car"').trigramText).toBeNull();
    expect(parseSearchQuery("castle OR drone").trigramText).toBeNull();
  });

  it("builds the excluded query from the negated terms only", () => {
    expect(parseSearchQuery("drone -toy").excludedQuery).toBe("toy");
    expect(parseSearchQuery('drone -"toy car" -x').excludedQuery).toBe(
      "(toy <-> car) | x",
    );
    expect(parseSearchQuery("drone").excludedQuery).toBeNull();
  });

  it("builds the headline query from positive terms only", () => {
    expect(parseSearchQuery('drone -"toy car"').headlineQuery).toBe("drone");
    expect(parseSearchQuery("drone -toy").headlineQuery).toBe("drone");
    expect(parseSearchQuery("castle OR drone -toy").headlineQuery).toBe(
      "castle | drone",
    );
    expect(parseSearchQuery("red drone").headlineQuery).toBe("red & drone:*");
  });

  it("does not count a standalone combining mark as a word", () => {
    expect(parseSearchQuery("\u0301\u0301")).toEqual({
      tsquery: null,
      headlineQuery: null,
      excludedQuery: null,
      trigramText: null,
    });
    expect(parseSearchQuery("\u0301abc").tsquery).toBe("abc:*");
    expect(parseSearchQuery("a \u0301 b").tsquery).toBe("a & b:*");
  });

  it("reads a decomposed letter as one word", () => {
    const composed = parseSearchQuery("caf\u00e9");
    const decomposed = parseSearchQuery("cafe\u0301");
    expect(composed.tsquery).toBe("caf\u00e9:*");
    expect(decomposed).toEqual(composed);
    expect(parseSearchQuery("re\u0301sume\u0301").tsquery).toBe(
      "r\u00e9sum\u00e9:*",
    );
  });

  it("drops symbols and tsquery operators from words", () => {
    expect(parseSearchQuery("a' | b & !c:*").tsquery).toBe("a & b & c:*");
    expect(parseSearchQuery("x'); drop table model; --").tsquery).toBe(
      "x & drop & table & model:*",
    );
  });

  it("returns nothing for symbols only", () => {
    expect(parseSearchQuery("!!! ??? ---")).toMatchObject({
      tsquery: null,
      trigramText: null,
    });
  });

  it("returns nothing for empty input", () => {
    expect(parseSearchQuery("")).toMatchObject({
      tsquery: null,
      trigramText: null,
    });
    expect(parseSearchQuery("   ").tsquery).toBeNull();
  });

  it("keeps letters with accents and non-Latin letters", () => {
    expect(parseSearchQuery("Café").tsquery).toBe("Café:*");
    expect(parseSearchQuery("дрон").tsquery).toBe("дрон:*");
  });

  it("gives no trigram text for fewer than 3 characters", () => {
    expect(parseSearchQuery("ab")).toMatchObject({
      tsquery: "ab:*",
      trigramText: null,
    });
    expect(parseSearchQuery("a b").trigramText).toBeNull();
    expect(parseSearchQuery("abc").trigramText).toBe("abc");
  });

  it("leaves excluded words out of the trigram text", () => {
    expect(parseSearchQuery("drone -toy").trigramText).toBe("drone");
  });
});
