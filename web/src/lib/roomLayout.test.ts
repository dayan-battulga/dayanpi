import { expect, it } from "vitest";
import { placeSeats } from "@/lib/roomLayout";

const FIT = { gap: 16, narrowest: 1.25, widest: 1.78 };

// How many seats sit in each row, top to bottom.
function countRows(count: number, width: number, height: number) {
  const rows = new Map<number, number>();
  for (const box of placeSeats(count, width, height, FIT)) {
    rows.set(Math.round(box.y), (rows.get(Math.round(box.y)) ?? 0) + 1);
  }
  return [...rows.values()];
}

it("fills a wide room 1 / 2 / 2+1 / 2x2 / 3+2 / 3x2, every seat between 5:4 and 16:9", () => {
  expect([1, 2, 3, 4, 5, 6].map((count) => countRows(count, 1100, 620))).toEqual([[1], [2], [2, 1], [2, 2], [3, 2], [3, 3]]);
  for (let count = 1; count <= 6; count += 1) {
    for (const box of placeSeats(count, 1100, 620, FIT)) {
      expect(box.width / box.height).toBeGreaterThanOrEqual(1.25 - 1e-9);
      expect(box.width / box.height).toBeLessThanOrEqual(1.78 + 1e-9);
    }
  }
});

it("centers each row and keeps every seat inside the room", () => {
  const boxes = placeSeats(3, 1100, 620, FIT);
  const last = boxes[2];
  expect(last.x + last.width / 2).toBeCloseTo(550); // the lone seat in the second row sits in the middle
  for (const box of boxes) {
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(1100 + 1e-9);
    expect(box.y + box.height).toBeLessThanOrEqual(620 + 1e-9);
  }
  expect(boxes[0].width).toBe(boxes[2].width); // every seat the same size
});

it("stacks seats in a tall, narrow room and never grows one past widestSeat", () => {
  expect(countRows(3, 360, 900)).toEqual([1, 1, 1]);
  expect(placeSeats(1, 3000, 2000, { ...FIT, widestSeat: 900 })[0].width).toBe(900);
});
