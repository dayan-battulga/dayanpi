import { X } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { Dialog } from "radix-ui";
import { useRef, useState, type Dispatch, type FormEvent, type KeyboardEvent, type PointerEvent, type SetStateAction } from "react";
import { Link } from "react-router";
import { QueueContents, QueueIcon, type QueueSetup } from "@/components/queue/FocusQueue";
import { PriorityChip } from "@/components/todo/PriorityChip";
import { TodoText } from "@/components/todo/TodoText";
import { PopDialog } from "@/components/ui/dialog";
import { useFocusQueue } from "@/hooks/useFocusQueue";
import { PHONE_QUERY, useMediaQuery } from "@/hooks/useMediaQuery";
import { useTodos } from "@/hooks/useTodos";
import { formatMinutes, listQueueOrder, readPlan } from "@/lib/focusQueue";
import { SPRINGS } from "@/lib/motion";
import { SHOW_EVERY_PRIORITY, TODO_TEXT_MAX, describeShown, listNotepad } from "@/lib/todos";
import type { FocusStatus, Priority, TodoItem } from "@/lib/types";

// Below 1280 px the notepad is a sheet: from the right on a laptop, from the bottom on a phone (SPEC's slide).
const FROM_SIDE = { opacity: 0, x: 24 };
const FROM_BOTTOM = { opacity: 0, y: 24 };
const ROW_IN = { opacity: 1, transition: SPRINGS.enter };
const ROW_OUT = { opacity: 0, transition: SPRINGS.exit };
const ROW_KEYS: Partial<Record<string, number>> = { ArrowUp: -1, ArrowDown: 1 }; // a row's dots move it a row

// RoomV2's to-do icon: three lines, each with a check.
export function NotepadIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 6h11M9 12h11M9 18h11m-17-12 1 1 2-2m-3 7 1 1 2-2m-3 7 1 1 2-2" />
    </svg>
  );
}

interface NotepadProps {
  focus: FocusStatus | undefined; // your own desk's: only you ever see the notepad
  now: number;
}

export interface NotepadContentsProps extends NotepadProps {
  kept: string[]; // added from the notepad this visit: they stay on it, whatever Settings → To-dos shows, until they get a priority
  setKept: Dispatch<SetStateAction<string[]>>;
}

export function countShown(focus: FocusStatus | undefined, kept: string[]): number {
  const listed = listNotepad(focus?.todos ?? { current: null, open: [], done: [] }, focus?.notepad ?? SHOW_EVERY_PRIORITY, kept);
  const count = listed.rows.length + (listed.current == null ? 0 : 1);
  return count;
}

// A row being dragged: its id and its priority's rows in the order they're being dragged into.
interface Drag {
  id: string;
  order: string[];
}

const readPriority = (item: TodoItem): Priority => item.priority ?? "none";

// The rows with the dragged one's priority in the order it's being dragged into (they sit together, high to none).
function showDragged(rows: TodoItem[], drag: Drag | null): TodoItem[] {
  const byId = new Map(rows.map((item) => [item.id, item]));
  const first = drag == null ? -1 : rows.findIndex((item) => drag.order.includes(item.id));
  const shown = drag == null || first < 0 ? rows : [...rows.slice(0, first), ...drag.order.flatMap((id) => byId.get(id) ?? []), ...rows.slice(first + drag.order.length)];
  return shown;
}

// The notepad (RoomV2.dc.html): which priorities show, what you're working on first, the rest by priority with their
// chips, and the add box. Checking one off sends it to Done on your Desk. Each row's dots drag it up or down inside its
// priority (Reorder.dc.html), or move it a row with the arrow keys; top to bottom is the focus queue's order.
export function NotepadContents({ focus, now, kept, setKept }: NotepadContentsProps) {
  const { todos, addTodo, changeTodo, moveTodo } = useTodos(focus?.todos, now);
  const shown = focus?.notepad ?? SHOW_EVERY_PRIORITY;
  const { current, rows } = listNotepad(todos, shown, kept);
  const [newText, setNewText] = useState("");
  const [drag, setDrag] = useState<Drag | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const working = focus?.state === "working";
  const shownRows = showDragged(rows, drag);
  const groupOf = (item: TodoItem) => rows.filter((row) => readPriority(row) === readPriority(item)).map((row) => row.id);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const text = newText.trim();
    if (text !== "") {
      setNewText("");
      const added = await addTodo(text);
      if (added == null) {
        setNewText((typed) => typed || text);
      } else {
        setKept((ids) => [...ids, added]);
      }
    }
  };
  const pick = (id: string, priority: Priority) => {
    changeTodo(id, { priority });
    if (priority !== "none") {
      setKept((ids) => ids.filter((keptId) => keptId !== id));
    }
  };
  // Puts id at `to` in its priority's order, by naming the row it lands in front of (none: last in the list, which is
  // last in its priority too).
  const place = (id: string, order: string[], to: number) => {
    const others = order.filter((other) => other !== id);
    const before = to < others.length ? others[to] : null;
    if (order.indexOf(id) !== to) {
      moveTodo(id, before);
    }
  };
  const startDragging = (event: PointerEvent<HTMLButtonElement>, item: TodoItem) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ id: item.id, order: groupOf(item) });
  };
  // The row under the pointer trades places with the dragged one, and the rows slide (Motion layout) as it goes.
  const dragOver = (event: PointerEvent<HTMLButtonElement>) => {
    const rowsHere = [...(list.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])];
    const under = rowsHere.find((row) => {
      const box = row.getBoundingClientRect();
      return event.clientY >= box.top && event.clientY < box.bottom;
    })?.dataset.row;
    if (drag != null && under != null && under !== drag.id && drag.order.includes(under)) {
      const order = drag.order.filter((id) => id !== drag.id);
      order.splice(drag.order.indexOf(under), 0, drag.id);
      setDrag({ id: drag.id, order });
    }
  };
  const drop = (event: PointerEvent<HTMLButtonElement>, item: TodoItem) => {
    if (drag != null && event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
      place(item.id, groupOf(item), drag.order.indexOf(item.id));
    }
    setDrag(null);
  };
  const nudge = (event: KeyboardEvent<HTMLButtonElement>, item: TodoItem) => {
    const step = ROW_KEYS[event.key];
    const order = groupOf(item);
    const to = order.indexOf(item.id) + (step ?? 0);
    if (step != null) {
      event.preventDefault();
      if (to >= 0 && to < order.length) {
        place(item.id, order, to);
      }
    }
  };

  return (
    <>
      <p className="notepad-sub">
        {describeShown(shown)} · only you see this ·{" "}
        <Link className="notepad-change" to="/settings" state={{ section: "todos" }}>
          change
        </Link>
      </p>
      {current != null && (
        <div className="notepad-current" data-working={working || undefined}>
          <input type="checkbox" className="todo-check" checked={false} onChange={() => changeTodo(current.id, { done: true })} aria-label={`Done: ${current.text}`} />
          <TodoText text={current.text} place="notepad" onSave={(text) => changeTodo(current.id, { text })} />
          <span className="notepad-working">{working ? "Working" : "Paused"}</span>
        </div>
      )}
      <ul className="notepad-list" aria-label="Your to-dos" ref={list}>
        <AnimatePresence mode="popLayout" initial={false}>
          {shownRows.map((item) => (
            <m.li
              key={item.id}
              layout
              className="notepad-row"
              data-row={item.id}
              data-lifted={drag?.id === item.id || undefined}
              initial={{ opacity: 0 }}
              animate={ROW_IN}
              exit={ROW_OUT}
              transition={{ layout: SPRINGS.layout }}
            >
              <button
                type="button"
                className="notepad-grip"
                aria-label={`Move ${item.text}: drag, or use the up and down arrows`}
                title="Drag to reorder"
                onPointerDown={(event) => startDragging(event, item)}
                onPointerMove={dragOver}
                onPointerUp={(event) => drop(event, item)}
                onPointerCancel={() => setDrag(null)}
                onKeyDown={(event) => nudge(event, item)}
              >
                <svg width="10" height="15" viewBox="0 0 12 18" fill="currentColor" aria-hidden="true">
                  <circle cx="3" cy="3" r="1.4" />
                  <circle cx="9" cy="3" r="1.4" />
                  <circle cx="3" cy="9" r="1.4" />
                  <circle cx="9" cy="9" r="1.4" />
                  <circle cx="3" cy="15" r="1.4" />
                  <circle cx="9" cy="15" r="1.4" />
                </svg>
              </button>
              <input type="checkbox" className="todo-check" checked={false} onChange={() => changeTodo(item.id, { done: true })} aria-label={`Done: ${item.text}`} />
              <TodoText text={item.text} place="notepad" onSave={(text) => changeTodo(item.id, { text })} />
              {readPlan(item) > 0 && <span className="notepad-plan">{formatMinutes(readPlan(item))}</span>}
              <PriorityChip priority={readPriority(item)} text={item.text} onPick={(priority) => pick(item.id, priority)} />
            </m.li>
          ))}
        </AnimatePresence>
      </ul>
      <form className="notepad-add" onSubmit={submit}>
        <label htmlFor="notepad-new" className="sr-only">
          New to-do
        </label>
        <input
          id="notepad-new"
          className="notepad-add-input"
          value={newText}
          onChange={(event) => setNewText(event.target.value)}
          maxLength={TODO_TEXT_MAX}
          placeholder="Add a to-do"
          autoComplete="off"
        />
        <span className="notepad-enter" aria-hidden="true">
          ↵
        </span>
      </form>
      <p className="notepad-note">New to-dos start with no priority. Drag the dots to reorder inside a priority: top to bottom is your focus queue’s order.</p>
    </>
  );
}

// Below 1280 px: a Notepad button that opens the same notepad as a sheet.
export function NotepadSheet({ focus, now }: NotepadProps) {
  const [open, setOpen] = useState(false);
  const [kept, setKept] = useState<string[]>([]);
  const phone = useMediaQuery(PHONE_QUERY);
  return (
    <>
      <button type="button" className="button button-line notepad-open" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <NotepadIcon />
        <span className="head-button-text">Notepad</span>
      </button>
      <PopDialog open={open} onOpenChange={setOpen} className="notepad-sheet" hidden={phone ? FROM_BOTTOM : FROM_SIDE}>
        <div className="rail-head">
          <Dialog.Title className="rail-title">Notepad</Dialog.Title>
          <Dialog.Close className="rail-toggle" aria-label="Close">
            <X size={18} strokeWidth={1.8} aria-hidden="true" />
          </Dialog.Close>
        </div>
        <NotepadContents focus={focus} now={now} kept={kept} setKept={setKept} />
      </PopDialog>
    </>
  );
}

// Below 1280 px, next to it: a Focus queue button that opens the queue as the same kind of sheet.
export function QueueSheet({ focus, now, receivedAt, setup }: NotepadProps & { receivedAt: number; setup: QueueSetup }) {
  const [open, setOpen] = useState(false);
  const phone = useMediaQuery(PHONE_QUERY);
  const control = useFocusQueue(focus, now, receivedAt);
  const order = listQueueOrder(control.todos, focus?.notepad ?? SHOW_EVERY_PRIORITY, [], control.queue.task_id);
  return (
    <>
      <button type="button" className="button button-line notepad-open" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <QueueIcon size={18} />
        <span className="head-button-text">Focus queue</span>
      </button>
      <PopDialog open={open} onOpenChange={setOpen} className="notepad-sheet" hidden={phone ? FROM_BOTTOM : FROM_SIDE}>
        <div className="rail-head">
          <Dialog.Title className="rail-title">Focus queue</Dialog.Title>
          <Dialog.Close className="rail-toggle" aria-label="Close">
            <X size={18} strokeWidth={1.8} aria-hidden="true" />
          </Dialog.Close>
        </div>
        <QueueContents control={control} order={order} now={now} setup={setup} />
      </PopDialog>
    </>
  );
}
