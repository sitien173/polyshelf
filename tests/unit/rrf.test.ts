import { describe, expect, it } from "vitest";
import { rrfMerge } from "@/server/services/search";

describe("rrfMerge", () => {
  it("puts an id that appears in both lists first", () => {
    expect(
      rrfMerge([
        ["a", "b"],
        ["b", "c"],
      ]),
    ).toEqual(["b", "a", "c"]);
  });

  it("scores with 1 / (k + rank) and k defaults to 60", () => {
    // a: 1/61 in list 1 only. x: 1/62 + 1/62 in lists 1 and 2 is larger.
    expect(
      rrfMerge([
        ["a", "x"],
        ["y", "x"],
      ]),
    ).toEqual(["x", "a", "y"]);
    // With k = 0, rank 1 in one list beats rank 2 in two lists: 1 > 1/2 + 1/2 is false, tie goes to first seen.
    expect(
      rrfMerge(
        [
          ["a", "x"],
          ["y", "x"],
        ],
        0,
      ),
    ).toEqual(["a", "x", "y"]);
  });

  it("keeps the first-seen order for equal scores", () => {
    expect(rrfMerge([["a"], ["b"]])).toEqual(["a", "b"]);
  });

  it("returns one list unchanged and an empty result for no lists", () => {
    expect(rrfMerge([["a", "b", "c"]])).toEqual(["a", "b", "c"]);
    expect(rrfMerge([])).toEqual([]);
    expect(rrfMerge([[], []])).toEqual([]);
  });
});
