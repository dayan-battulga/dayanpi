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
    const seatWidth = Math.min(cellWidth, cellHeight * fit.widest, fit.widestSeat ?? Infinity);
    const seatHeight = Math.min(cellHeight, seatWidth / fit.narrowest);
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
