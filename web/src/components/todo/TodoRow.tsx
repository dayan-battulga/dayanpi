import { X } from "lucide-react";
import { m } from "motion/react";
import type { Ref } from "react";
import { PriorityChip } from "@/components/todo/PriorityChip";
import { TodoText } from "@/components/todo/TodoText";
import { formatDuration } from "@/lib/format";
import { SPRINGS } from "@/lib/motion";
import type { TodoChange } from "@/lib/todos";
import type { TodoItem } from "@/lib/types";

// A new row rises in; a row leaving fades where it was while the rest slide into its place.
const ROW_HIDDEN = { opacity: 0, y: 10, filter: "blur(4px)" };
const ROW_SHOWN = { opacity: 1, y: 0, filter: "blur(0px)", transitionEnd: { filter: "none" }, transition: SPRINGS.enter };
const ROW_LEAVING = { opacity: 0, transition: SPRINGS.exit };

interface TodoRowProps {
  item: TodoItem;
  done: boolean;
  current: boolean;
  focused: boolean; // Working while you are, Paused otherwise
  isNew: boolean; // just added, so it rises in
  onChange: (change: TodoChange) => void;
  onDelete: () => void;
  ref?: Ref<HTMLLIElement>; // AnimatePresence's popLayout measures the row through it
}

// One to-do, like Desk's: the checkbox, the text (click it to edit), an open one's priority chip, its time, and Start,
// or Working/Paused on the current one. layoutId lets a checked row slide down into Done and back up.
export function TodoRow({ item, done, current, focused, isNew, onChange, onDelete, ref }: TodoRowProps) {
  const pill = focused ? "Working" : "Paused";
  return (
    <m.li
      ref={ref}
      layout
      layoutId={`todo-${item.id}`}
      className="todo-row"
      data-current={current || undefined}
      data-done={done || undefined}
      initial={isNew ? ROW_HIDDEN : false}
      animate={ROW_SHOWN}
      exit={ROW_LEAVING}
      transition={{ layout: SPRINGS.layout }}
    >
      <input type="checkbox" className="todo-check" checked={done} onChange={() => onChange({ done: !done })} aria-label={`${done ? "Not done" : "Done"}: ${item.text}`} />
      <TodoText text={item.text} place="desk" onSave={(text) => onChange({ text })} />
      {!done && <PriorityChip priority={item.priority ?? "none"} text={item.text} onPick={(priority) => onChange({ priority })} />}
      <span className="todo-time">{item.seconds > 0 ? formatDuration(item.seconds) : "—"}</span>
      {!done && current && (
        <button type="button" className="todo-pill" data-working={focused || undefined} aria-pressed="true" aria-label={`Stop working on ${item.text}`} onClick={() => onChange({ current: false })}>
          {pill}
        </button>
      )}
      {!done && !current && (
        <button type="button" className="todo-start" aria-pressed="false" aria-label={`Work on ${item.text}`} onClick={() => onChange({ current: true })}>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <polygon points="6 3 20 12 6 21 6 3" />
          </svg>
          Start
        </button>
      )}
      <button type="button" className="todo-delete" aria-label={`Delete ${item.text}`} onClick={onDelete}>
        <X size={16} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </m.li>
  );
}
