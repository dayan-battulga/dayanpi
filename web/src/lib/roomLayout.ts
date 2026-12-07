// Layout A, "Fill the screen" (Room.dc.html): every seat as big as the space allows, each between 5:4 and 16:9, rows
// filled from the top and each row centered, so 1 / 2 / 2+1 / 2x2 / 3+2 / 3x2. The picker's small previews use it too.

export interface SeatBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SeatFit {
  gap: number;
  narrowest: number; // width over height
  widest: number;
  widestSeat?: number; // px; a seat never grows past this
}

// The column count that gives the biggest seats, and their size.
function fitGrid(count: number, width: number, height: number, fit: SeatFit) {
  let best = { columns: 1, width: 0, height: 0 };
  for (let columns = 1; columns <= count; columns += 1) {
    const rows = Math.ceil(count / columns);
    const cellWidth = (width - (columns - 1) * fit.gap) / columns;
    const cellHeight = (height - (rows - 1) * fit.gap) / rows;
    const seatWidth = Math.max(0, Math.min(cellWidth, cellHeight * fit.widest, fit.widestSeat ?? Infinity));
    const seatHeight = Math.max(0, Math.min(cellHeight, seatWidth / fit.narrowest));
    if (seatWidth * seatHeight > best.width * best.height + 1) {
      best = { columns, width: seatWidth, height: seatHeight };
    }
  }
  return best;
}

// Where each of `count` seats goes inside width x height.
export function placeSeats(count: number, width: number, height: number, fit: SeatFit): SeatBox[] {
  const grid = fitGrid(count, width, height, fit);
  const rows = Math.ceil(count / grid.columns);
  const top = (height - (rows * grid.height + (rows - 1) * fit.gap)) / 2;
  const boxes = Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / grid.columns);
    const inRow = Math.min(grid.columns, count - row * grid.columns);
    const column = index - row * grid.columns;
    const left = (width - (inRow * grid.width + (inRow - 1) * fit.gap)) / 2;
    return { x: left + column * (grid.width + fit.gap), y: top + row * (grid.height + fit.gap), width: grid.width, height: grid.height };
  });
  return boxes;
}

// The room's fit (Room.dc.html): seats between 5:4 and 16:9 and at most 980 px wide, and alone a wide one up to 880 px.
// A phone stands them up to 4:5, so up to three go in one column before it splits in two.
export function findSeatFit(count: number, phone: boolean): SeatFit {
  const alone = count === 1;
  const fit = phone ? { gap: 10, narrowest: alone ? 1.2 : 0.8, widest: 2 } : { gap: 14, narrowest: alone ? 1.7 : 1.25, widest: 1.78, widestSeat: alone ? 880 : 980 };
  return fit;
}

export type SeatSize = "small" | "medium" | "large";

// How much a seat has room for: a small one drops its chip and shrinks its text.
export function readSeatSize(box: SeatBox): SeatSize {
  const size = box.width < 220 || box.height < 160 ? "small" : box.height >= 280 && box.width >= 400 ? "large" : "medium";
  return size;
}
