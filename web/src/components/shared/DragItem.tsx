import { useDragControls, type HTMLMotionProps } from "motion/react";
import { Reorder } from "motion/react-m";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";
import type { DragOrder } from "@/hooks/useDragOrder";
import { SPRINGS } from "@/lib/motion";

const STEP_KEYS: Partial<Record<string, number>> = { ArrowUp: -1, ArrowDown: 1 }; // the dots move their row a place

interface DragItemProps extends Omit<HTMLMotionProps<"li">, "children" | "value" | "layout" | "onDragStart" | "onDragEnd"> {
  id: string;
  order: DragOrder;
  label: string; // the dots' name, "Move <task>: drag, or use the up and down arrows"
  children: (grip: ReactNode) => ReactNode; // the row, with the dots wherever it puts them
}

// One row of a Reorder.Group (hooks/useDragOrder): only its dots start a drag, so its text, boxes and menus work as
// ever and a finger on the rest of it still scrolls. It lifts while it's dragged and the others slide out of its way.
export function DragItem({ id, order, label, children, transition = { layout: SPRINGS.layout }, ...rest }: DragItemProps) {
  const controls = useDragControls();
  const press = (event: PointerEvent<HTMLButtonElement>) => {
    event.preventDefault(); // no text selection or focus ring from a drag
    order.grab(id);
    controls.start(event);
  };
  const nudge = (event: KeyboardEvent<HTMLButtonElement>) => {
    const by = STEP_KEYS[event.key];
    if (by != null) {
      event.preventDefault();
      order.step(id, by);
    }
  };
  const grip = (
    <button type="button" className="drag-grip" aria-label={label} title="Drag to reorder" onPointerDown={press} onPointerUp={order.release} onKeyDown={nudge}>
      <svg width="10" height="15" viewBox="0 0 12 18" fill="currentColor" aria-hidden="true">
        <circle cx="3" cy="3" r="1.4" />
        <circle cx="9" cy="3" r="1.4" />
        <circle cx="3" cy="9" r="1.4" />
        <circle cx="9" cy="9" r="1.4" />
        <circle cx="3" cy="15" r="1.4" />
        <circle cx="9" cy="15" r="1.4" />
      </svg>
    </button>
  );
  return (
    <Reorder.Item
      value={id}
      layout="position"
      dragListener={false}
      dragControls={controls}
      tabIndex={undefined} // Reorder's own roving tab stop would put every row in the tab order besides its controls
      onDragStart={order.lift}
      onDragEnd={order.drop}
      data-lifted={order.lifted === id || undefined}
      transition={transition}
      {...rest}
    >
      {children(grip)}
    </Reorder.Item>
  );
}
