import { X } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { Dialog } from "radix-ui";
import { Reorder } from "motion/react-m";
import { useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { Link } from "react-router";
import { QueueIcon } from "@/components/queue/Dial";
import { QueueContents, type QueueSetup } from "@/components/queue/FocusQueue";
import { DragItem } from "@/components/shared/DragItem";
import { PriorityChip } from "@/components/todo/PriorityChip";
import { TodoText } from "@/components/todo/TodoText";
import { PopDialog } from "@/components/ui/dialog";
import { useDragOrder } from "@/hooks/useDragOrder";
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

const readPriority = (item: TodoItem): Priority => item.priority ?? "none";

// The notepad (RoomV2.dc.html): which priorities show, what you're working on first, the rest by priority with their
// chips, and the add box. Checking one off sends it to Done on your Desk. Each row's dots drag it up or down inside its
// priority (Reorder.dc.html), or move it a row with the arrow keys; top to bottom is the order the focus queue starts in.
export function NotepadContents({ focus, now, kept, setKept }: NotepadContentsProps) {
  const { todos, addTodo, changeTodo, moveTodo } = useTodos(focus?.todos, now);
  const shown = focus?.notepad ?? SHOW_EVERY_PRIORITY;
  const { current, rows } = listNotepad(todos, shown, kept);
  const [newText, setNewText] = useState("");
  const working = focus?.state === "working";
  const byId = new Map(rows.map((item) => [item.id, item]));
  const groupOf = (id: string) => rows.filter((row) => readPriority(row) === readPriority(byId.get(id) ?? row)).map((row) => row.id);
  // A row lands in front of the one after it in its priority, or last in the list when it's last of its priority
  // (which keeps it last of its priority too).
  const place = (order: string[], moved: string) => moveTodo(moved, order[order.indexOf(moved) + 1] ?? null);
  const drag = useDragOrder(rows.map((item) => item.id), place, groupOf);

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
      <Reorder.Group as="ul" axis="y" className="notepad-list" aria-label="Your to-dos" values={drag.values} onReorder={drag.onReorder}>
        <AnimatePresence mode="popLayout" initial={false}>
          {drag.ids.flatMap((id) => byId.get(id) ?? []).map((item) => (
            <DragItem
              key={item.id}
              id={item.id}
              order={drag}
              label={`Move ${item.text}: drag, or use the up and down arrows`}
              className="notepad-row"
              data-row={item.id}
              initial={{ opacity: 0 }}
              animate={ROW_IN}
              exit={ROW_OUT}
            >
              {(grip) => (
                <>
                  {grip}
                  <input type="checkbox" className="todo-check" checked={false} onChange={() => changeTodo(item.id, { done: true })} aria-label={`Done: ${item.text}`} />
                  <TodoText text={item.text} place="notepad" onSave={(text) => changeTodo(item.id, { text })} />
                  {readPlan(item) > 0 && <span className="notepad-plan">{formatMinutes(readPlan(item))}</span>}
                  <PriorityChip priority={readPriority(item)} text={item.text} onPick={(priority) => pick(item.id, priority)} />
                </>
              )}
            </DragItem>
          ))}
        </AnimatePresence>
      </Reorder.Group>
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
      <p className="notepad-note">New to-dos start with no priority. Drag the dots to reorder inside a priority: the focus queue starts in this order.</p>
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
  const order = listQueueOrder(control.todos, focus?.notepad ?? SHOW_EVERY_PRIORITY, [], control.queue.task_id, control.queue.order);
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
