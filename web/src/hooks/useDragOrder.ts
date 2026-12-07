import { useState } from "react";
import { isSameOrder, placeHeld, stepOrder } from "@/lib/dragOrder";

interface Held {
  id: string; // the row on the dots
  order: string[]; // the rows it can trade places with, in the order it's dragging them into
  lifted: boolean; // Motion has started dragging it: past a press
}

export interface DragOrder {
  ids: string[]; // the rows in the order to draw them
  values: string[]; // Reorder.Group's: the rows the held one trades places with, or every row
  lifted: string | null; // the row being dragged, for its lifted look
  onReorder: (order: string[]) => void;
  grab: (id: string) => void; // a press on a row's dots
  lift: () => void; // Motion started dragging it
  release: () => void; // let go: a press that never became a drag just ends
  drop: () => void; // Motion's drag ended: the move, if the order changed
  step: (id: string, by: number) => void; // the dots' arrow keys
}

// A list whose rows drag by their dots into a new order (components/shared/DragItem over Motion's Reorder, which follows
// the pointer from the window, so React moving the rows mid-drag never drops it). groupOf says which rows a row can pass
// (the notepad: its own priority's); onMove gets that group's new order and the row that moved, once, when it's let go
// (or at once for an arrow key). The order stays held until then, so the stream's snapshots don't pull it back.
export function useDragOrder(ids: string[], onMove: (order: string[], moved: string) => void, groupOf: (id: string) => string[] = () => ids): DragOrder {
  const [held, setHeld] = useState<Held | null>(null);
  const values = held == null ? ids : held.order.filter((id) => ids.includes(id));

  const grab = (id: string) => setHeld({ id, order: groupOf(id), lifted: false });
  const lift = () => setHeld((current) => (current == null ? current : { ...current, lifted: true }));
  const release = () => setHeld((current) => (current != null && !current.lifted ? null : current));
  const onReorder = (order: string[]) => setHeld((current) => (current == null ? current : { ...current, order }));
  const drop = () => {
    if (held != null && held.lifted && !isSameOrder(values, groupOf(held.id))) {
      onMove(values, held.id);
    }
    setHeld(null);
  };
  const step = (id: string, by: number) => {
    const moved = stepOrder(groupOf(id), id, by);
    if (moved != null) {
      onMove(moved, id);
    }
  };
  const order = {
    ids: held == null ? ids : placeHeld(ids, held.order),
    values,
    lifted: held?.lifted ? held.id : null,
    onReorder,
    grab,
    lift,
    release,
    drop,
    step,
  };
  return order;
}
