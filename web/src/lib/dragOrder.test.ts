import { describe, expect, it } from "vitest";
import { isSameOrder, placeHeld, stepOrder } from "@/lib/dragOrder";

describe("placeHeld", () => {
  it("puts the held rows in their dragged order in the spots they had, leaving the others where they are", () => {
    expect(placeHeld(["a", "b", "c", "d", "e"], ["c", "b"])).toEqual(["a", "c", "b", "d", "e"]);
    expect(placeHeld(["a", "b", "c", "d"], ["d", "a"])).toEqual(["d", "b", "c", "a"]);
  });

  it("skips held rows that left mid-drag and keeps rows that joined in their own spots", () => {
    expect(placeHeld(["a", "c", "x"], ["c", "gone", "a"])).toEqual(["c", "a", "x"]);
  });
});

describe("stepOrder", () => {
  it("moves a row a place up or down, and nowhere past either end", () => {
    expect(stepOrder(["a", "b", "c"], "c", -1)).toEqual(["a", "c", "b"]);
    expect(stepOrder(["a", "b", "c"], "a", 1)).toEqual(["b", "a", "c"]);
    expect(stepOrder(["a", "b", "c"], "a", -1)).toBeNull();
    expect(stepOrder(["a", "b", "c"], "c", 1)).toBeNull();
    expect(stepOrder(["a", "b"], "gone", 1)).toBeNull();
  });
});

it("tells two orders apart", () => {
  expect(isSameOrder(["a", "b"], ["a", "b"])).toBe(true);
  expect(isSameOrder(["a", "b"], ["b", "a"])).toBe(false);
  expect(isSameOrder(["a"], ["a", "b"])).toBe(false);
});
