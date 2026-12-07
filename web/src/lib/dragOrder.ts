// Dragging rows into a new order (hooks/useDragOrder): what the list looks like mid-drag, and a keyboard step.

// The rows as drawn while some of them are held in a dragged order: each held row takes the next spot the held rows
// had among ids, so rows outside them stay put. Held ids that left the list are skipped, and rows that joined it
// mid-drag keep their own spots.
export function placeHeld(ids: string[], held: string[]): string[] {
  const present = held.filter((id) => ids.includes(id));
  const placed = ids.reduce<{ order: string[]; next: number }>(
    (sofar, id) => (held.includes(id) ? { order: [...sofar.order, present[sofar.next]], next: sofar.next + 1 } : { order: [...sofar.order, id], next: sofar.next }),
    { order: [], next: 0 },
  );
  return placed.order;
}

// order with id moved `by` places (the arrow keys), or null when that's past either end.
export function stepOrder(order: string[], id: string, by: number): string[] | null {
  const from = order.indexOf(id);
  const to = from + by;
  const others = order.filter((other) => other !== id);
  const moved = from < 0 || to < 0 || to >= order.length || by === 0 ? null : [...others.slice(0, to), id, ...others.slice(to)];
  return moved;
}

export const isSameOrder = (first: string[], second: string[]) => first.length === second.length && first.every((id, index) => id === second[index]);
