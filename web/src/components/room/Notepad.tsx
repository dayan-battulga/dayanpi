import { X } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { Dialog } from "radix-ui";
import { Reorder } from "motion/react-m";
import { useState, type ReactNode } from "react";
import { QueueIcon } from "@/components/queue/Dial";
import { QueueContents, type QueueSetup } from "@/components/queue/FocusQueue";
import { DragItem } from "@/components/shared/DragItem";
import { PriorityChip } from "@/components/todo/PriorityChip";
import { TodoAdd } from "@/components/todo/TodoAdd";
import { TodoText } from "@/components/todo/TodoText";
import { PopDialog } from "@/components/ui/dialog";
import { useDragOrder } from "@/hooks/useDragOrder";
import { useFocusQueue } from "@/hooks/useFocusQueue";
import { PHONE_QUERY, useMediaQuery } from "@/hooks/useMediaQuery";
import { useTodos } from "@/hooks/useTodos";
import { formatCompactMinutes } from "@/lib/calendar";
import { listQueueOrder, readPlan } from "@/lib/focusQueue";
import { SPRINGS } from "@/lib/motion";
import { listNotepad } from "@/lib/todos";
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

const readPriority = (item: TodoItem): Priority => item.priority ?? "none";

// The notepad (RoomV2.dc.html): every open to-do, what you're working on first, the rest by priority with their
// chips, and the add box. Checking one off sends it to Done on your Desk. Each row's dots drag it up or down inside its
// priority (Reorder.dc.html), or move it a row with the arrow keys; top to bottom is the order the focus queue starts in.
export function NotepadContents({ focus, now }: NotepadProps) {
  const { todos, addTodo, changeTodo, moveTodo } = useTodos(focus?.todos, now);
  const { current, rows } = listNotepad(todos);
  const working = focus?.state === "working";
  const byId = new Map(rows.map((item) => [item.id, item]));
  const groupOf = (id: string) => rows.filter((row) => readPriority(row) === readPriority(byId.get(id) ?? row)).map((row) => row.id);
  // A row lands in front of the one after it in its priority, or last in the list when it's last of its priority
  // (which keeps it last of its priority too).
  const place = (order: string[], moved: string) => moveTodo(moved, order[order.indexOf(moved) + 1] ?? null);
  const drag = useDragOrder(rows.map((item) => item.id), place, groupOf);
  return (
    <>
      <p className="notepad-sub">Only you see this</p>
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
              name={item.text}
              className="notepad-row"
              data-row={item.id}
              initial={{ opacity: 0 }}
              animate={ROW_IN}
              exit={ROW_OUT}
            >
              <input type="checkbox" className="todo-check" checked={false} onChange={() => changeTodo(item.id, { done: true })} aria-label={`Done: ${item.text}`} />
              <TodoText text={item.text} place="notepad" onSave={(text) => changeTodo(item.id, { text })} />
              {readPlan(item) > 0 && <span className="notepad-plan">{formatCompactMinutes(readPlan(item))}</span>}
              <PriorityChip priority={readPriority(item)} text={item.text} onPick={(priority) => changeTodo(item.id, { priority })} />
            </DragItem>
          ))}
        </AnimatePresence>
      </Reorder.Group>
      <TodoAdd id="notepad-new" className="notepad-add" onAdd={addTodo}>
        <span className="notepad-enter" aria-hidden="true">
          ↵
        </span>
      </TodoAdd>
      <p className="notepad-note">New to-dos start with no priority. Drag the dots to reorder inside a priority: the focus queue starts in this order.</p>
    </>
  );
}

// A button in the room's head that opens its contents as a sheet, under its own name.
function RoomSheet({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const phone = useMediaQuery(PHONE_QUERY);
  return (
    <>
      <button type="button" className="button button-line notepad-open" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {icon}
        <span className="head-button-text">{label}</span>
      </button>
      <PopDialog open={open} onOpenChange={setOpen} className="notepad-sheet" hidden={phone ? FROM_BOTTOM : FROM_SIDE}>
        <div className="rail-head">
          <Dialog.Title className="rail-title">{label}</Dialog.Title>
          <Dialog.Close className="rail-toggle" aria-label="Close">
            <X size={18} strokeWidth={1.8} aria-hidden="true" />
          </Dialog.Close>
        </div>
        {children}
      </PopDialog>
    </>
  );
}

// Below 1280 px: a Notepad button that opens the same notepad as a sheet.
export function NotepadSheet({ focus, now }: NotepadProps) {
  return (
    <RoomSheet icon={<NotepadIcon />} label="Notepad">
      <NotepadContents focus={focus} now={now} />
    </RoomSheet>
  );
}

// Below 1280 px, next to it: a Focus queue button that opens the queue as the same kind of sheet.
export function QueueSheet({ focus, now, receivedAt, setup }: NotepadProps & { receivedAt: number; setup: QueueSetup }) {
  const control = useFocusQueue(focus, now, receivedAt);
  const order = listQueueOrder(control.todos, control.queue.order);
  return (
    <RoomSheet icon={<QueueIcon size={18} />} label="Focus queue">
      <QueueContents control={control} order={order} now={now} setup={setup} />
    </RoomSheet>
  );
}
