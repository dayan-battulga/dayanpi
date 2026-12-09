import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import { X } from "lucide-react";
import { AnimatePresence, m, useReducedMotionConfig } from "motion/react";
import { Reorder } from "motion/react-m";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { StateTimer } from "@/components/focus/FocusNow";
import { BreakDial, DIAL_C, DoneDial, MiniRing, PlanRing, QueueIcon, StartRing, SummaryDial, TaskDial, type DialMotion } from "@/components/queue/Dial";
import { BreakPill, PlanPill, TimeField } from "@/components/queue/TimeField";
import { DragItem } from "@/components/shared/DragItem";
import { TodoAdd } from "@/components/todo/TodoAdd";
import { useDragOrder } from "@/hooks/useDragOrder";
import type { QueueControl } from "@/hooks/useFocusQueue";
import { formatCompactMinutes } from "@/lib/calendar";
import { formatClock, formatDuration, formatTimeOfDay } from "@/lib/format";
import { SPRINGS } from "@/lib/motion";
import {
  describeOver,
  layoutPlanRing,
  layoutSummaryRing,
  planQueue,
  readBreak,
  readDial,
  readPlan,
  summarizeQueue,
  type QueuePlan,
} from "@/lib/focusQueue";
import type { FocusQueue, QueueFinished, TodoItem } from "@/lib/types";

const SETUP_C = 2 * Math.PI * 24;
const DONE_MS = 1700; // how long Done's closing dial stays before the break or the summary: its check is drawn by 1.05 s
const FLIGHT_S = 0.7; // then the check flies to its pip, landing as the moment ends (dashboard.css's dial-check-leave starts with it)
const FLIGHT_PX = 44; // .queue-flight's size as it leaves the dial
const PIP_PX = 8; // .queue-pip's
const PIPS_MAX = 12; // a longer queue says its count in words: the row would run into the line beside it
const PIP_STATES = { todo: { scale: 1 }, done: { scale: [1, 1.6, 1] } }; // a pip pops as it fills
const RISE_S = 0.5; // .queue-rise
const UP_NEXT_SHOWN = 3;
const TWO_DIGITS = { minimumIntegerDigits: 2 };
const SIXTY = { 1: { max: 5 } };
const TIME_PARTS = new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" });

// What a time field holds while you type, before it's saved, so Start can count it (TimeField's onDraft).
function useTimeDrafts() {
  const [drafts, setDrafts] = useState<Record<string, number | null>>({});
  const draft = (id: string) => (minutes: number | null | undefined) =>
    setDrafts((current) => {
      const { [id]: _dropped, ...rest } = current;
      return minutes === undefined ? rest : { ...rest, [id]: minutes };
    });
  const planOf = (item: TodoItem) => (item.id in drafts ? (drafts[item.id] ?? 0) : readPlan(item));
  return { draft, planOf };
}

const dot = (item: { priority?: string }) => <span className="priority-dot queue-dot" data-priority={item.priority ?? "none"} aria-hidden="true" />;
const countTasks = (count: number) => `${count} ${count === 1 ? "task" : "tasks"}`;
const stagger = (index: number, start: number, step: number) => ({ animationDelay: `${(start + index * step).toFixed(2)}s` }) as CSSProperties;

// The rows of a list you can drag rise once as the view opens (.queue-rise). React puts a row it moves back into the
// page, which replays a CSS animation from its start, so the list drops the class once the last rise is over, or as
// soon as a drag starts.
function useRiseOnce(lastDelayS: number, dragging: boolean): string {
  const [rising, setRising] = useState(true);
  const [lastS] = useState(lastDelayS + RISE_S);
  if (rising && dragging) {
    setRising(false);
  }
  useEffect(() => {
    const timer = window.setTimeout(() => setRising(false), lastS * 1000);
    return () => window.clearTimeout(timer);
  }, [lastS]);
  return rising ? " queue-rise" : "";
}

// "9:58 pm" with its numbers rolling when the end time moves; screen readers get the plain time.
function EndTime({ at }: { at: number }) {
  const parts = TIME_PARTS.formatToParts(new Date(at * 1000));
  const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const period = read("dayPeriod").toLowerCase();
  return (
    <span className="end-time">
      <span className="sr-only">{formatTimeOfDay(at)}</span>
      <span aria-hidden="true">
        <NumberFlowGroup>
          <NumberFlow value={Number(read("hour"))} format={{ minimumIntegerDigits: read("hour").length }} />
          <NumberFlow value={Number(read("minute"))} prefix=":" format={TWO_DIGITS} digits={SIXTY} />
        </NumberFlowGroup>
        {period !== "" && ` ${period}`}
      </span>
    </span>
  );
}

// The line under the panel's head: where the queue is on the left, how far along on the right.
function QueueSub({ left, right, ready = false }: { left: string; right: string; ready?: boolean }) {
  return (
    <p className="queue-sub">
      <span>{left}</span>
      <span className="queue-sub-count" data-ready={ready || undefined}>
        {right}
      </span>
    </p>
  );
}

// Nothing running yet: four arcs round a ring, what the queue does, and the way into setting it up.
function QueueStart({ count, onBegin }: { count: number; onBegin: () => void }) {
  return (
    <>
      <QueueSub left="Not started" right="" />
      <div className="queue-start">
        <StartRing />
        <p className="queue-start-title">Work through your list</p>
        <p className="queue-start-text">One task at a time, starting in your notepad’s order. Each one gets a dial that fills against its time.</p>
        <button type="button" className="button button-ink button-block" disabled={count === 0} onClick={onBegin}>
          Start focus queue
        </button>
        <p className="queue-start-count">{count > 0 ? `${count} ${count === 1 ? "to-do" : "to-dos"} on your notepad` : "Add a to-do to your notepad first"}</p>
      </div>
    </>
  );
}

interface QueueSetupProps {
  order: TodoItem[];
  control: QueueControl;
  now: number;
  onCancel: () => void;
}

// Step one: a time for every to-do, typed or picked, with a break pill between each two, and a little ring of the
// evening that rebalances as times go in. Start unlocks, with one glow, once they all have one. Each task's dots drag it
// anywhere in the queue, whatever its priority: the queue keeps that order as its own (the notepad keeps its own).
function QueueSetup({ order, control, now, onCancel }: QueueSetupProps) {
  const { draft, planOf } = useTimeDrafts();
  const byId = new Map(order.map((item) => [item.id, item]));
  const drag = useDragOrder(order.map((item) => item.id), (ids) => void control.act({ action: "order", order: ids }));
  const tasks = drag.ids.flatMap((id) => byId.get(id) ?? []);
  const rise = useRiseOnce(0.03 + tasks.length * 0.07, drag.lifted != null);
  const plans = tasks.map(planOf);
  const missing = plans.filter((minutes) => minutes === 0).length;
  const ready = tasks.length > 0 && missing === 0;
  const minutes = tasks.reduce((sum, item, index) => sum + plans[index] + (index > 0 ? readBreak(item) : 0), 0);
  const start = () => void control.act({ action: "start", id: tasks[0].id });
  return (
    <>
      <QueueSub left="Setting up" right={`${tasks.length - missing} of ${tasks.length} set`} ready={ready} />
      <p className="queue-heading">How long for each?</p>
      <p className="queue-heading-sub">Type a time or pick one. Drag the dots to change the order.</p>
      <Reorder.Group as="ol" axis="y" className="queue-setup" aria-label="Your queue" values={drag.values} onReorder={drag.onReorder}>
        {tasks.flatMap((item, index) => [
          // Each break stays where it is while the tasks trade places, showing the break before whichever task is
          // after it, so a dragged task never changes height under the pointer.
          index > 0 && (
            <li key={`break-${index}`} className={`queue-break-row${rise}`} style={stagger(index, 0.06, 0.07)}>
              <BreakPill before={item.text} minutes={readBreak(item)} onPick={(picked) => control.setTimes(item.id, { break_minutes: picked })} />
            </li>
          ),
          <DragItem key={item.id} id={item.id} order={drag} name={item.text} className={`queue-row${rise}`} style={stagger(index, 0.03, 0.07)}>
            <span className="queue-n">{index + 1}</span>
            {dot(item)}
            <span className="queue-name">{item.text}</span>
            <TimeField name={item.text} minutes={readPlan(item)} onDraft={draft(item.id)} onSave={(picked) => control.setTimes(item.id, { plan_minutes: picked })} />
          </DragItem>,
        ])}
      </Reorder.Group>
      <div className="queue-plan queue-rise" data-ready={ready || undefined}>
        <PlanRing parts={layoutPlanRing(plans, SETUP_C, 4)} />
        <div className="queue-plan-text">
          <span className="queue-plan-label">All done around</span>
          <span className="queue-plan-time">{ready ? <EndTime at={now + minutes * 60} /> : "--:--"}</span>
          <span className="queue-plan-label">{ready ? `${formatCompactMinutes(minutes)} with breaks` : `${missing} still ${missing === 1 ? "needs" : "need"} a time`}</span>
        </div>
      </div>
      <button type="button" className="button button-ink button-block queue-go" data-ready={ready || undefined} disabled={!ready} onClick={() => void start()}>
        {ready ? "Start focus queue" : `Set ${missing} more ${missing === 1 ? "time" : "times"} to start`}
      </button>
      <button type="button" className="queue-quiet" onClick={onCancel}>
        Not now
      </button>
    </>
  );
}

// "All done around", as a pill: teal while it holds, amber with how much later once you've run over.
function EndChip({ plan, now }: { plan: QueuePlan; now: number }) {
  const slipping = plan.slipMinutes > 0;
  return (
    <p className="queue-end-chip queue-rise" data-slip={slipping || undefined} style={stagger(0, 0.25, 0)}>
      All done around <EndTime at={plan.endsAt ?? now} />
      {slipping && <span className="queue-end-slip">+{formatCompactMinutes(plan.slipMinutes)}</span>}
    </p>
  );
}

type SetTimes = QueueControl["setTimes"];
type SetOrder = (ids: string[]) => void;

interface UpNextProps {
  rest: TodoItem[];
  untimed: number;
  editing: boolean; // Edit queue: every task left, each with a × that deletes the to-do, and a box to add one
  onDelete: (id: string) => void; // these three are the same functions every render too
  onAdd: (text: string) => Promise<string | null>;
  setTimes: SetTimes; // the same function every render, so the list can skip the stopwatch's ticks
  setOrder: SetOrder; // the same, for a drag: the tasks left in their new order
}

// Everything Up next draws from the tasks left: a new snapshot every second brings new objects with the same values.
const readUpNextKey = (rest: TodoItem[]) => rest.map((item) => [item.id, item.text, item.priority ?? "none", readPlan(item), readBreak(item)].join("\u0001")).join("\u0002");
const isSameUpNext = (before: UpNextProps, after: UpNextProps) =>
  before.untimed === after.untimed &&
  before.editing === after.editing &&
  before.setTimes === after.setTimes &&
  before.setOrder === after.setOrder &&
  before.onDelete === after.onDelete &&
  before.onAdd === after.onAdd &&
  readUpNextKey(before.rest) === readUpNextKey(after.rest);

// A function made fresh each render, handed out as one function that always calls the newest, so memo'd Up next keeps
// skipping the stopwatch's ticks.
function useSteady<Args extends unknown[], Result>(latestFn: (...args: Args) => Result) {
  const latest = useRef(latestFn);
  useLayoutEffect(() => {
    latest.current = latestFn;
  });
  const steady = useCallback((...args: Args) => latest.current(...args), []);
  return steady;
}

// The next few tasks, each with the break before it, their times and breaks changeable where they are, and "then N
// more" opening the rest. Each one's dots drag it anywhere among them, whatever its priority. It redraws only when they
// change: seven time menus redrawn every second cost the page a second of script a minute.
const UpNext = memo(function UpNext({ rest, untimed, editing, setTimes, setOrder, onDelete, onAdd }: UpNextProps) {
  const [everything, setEverything] = useState(false);
  const shown = everything || editing ? rest : rest.slice(0, UP_NEXT_SHOWN);
  const byId = new Map(shown.map((item) => [item.id, item]));
  const later = rest.length - shown.length;
  const drag = useDragOrder(shown.map((item) => item.id), (ids) => setOrder([...ids, ...rest.slice(shown.length).map((item) => item.id)]));
  const rise = useRiseOnce(0.54 + UP_NEXT_SHOWN * 0.08, drag.lifted != null);
  const fold = useReducedMotionConfig() ? NO_FOLD : FOLD;
  const minutesLeft = rest.reduce((sum, item) => sum + readPlan(item) + readBreak(item), 0);
  const note = [minutesLeft > 0 ? `${formatCompactMinutes(minutesLeft)} after this` : "", untimed > 0 ? `${untimed} without a time` : ""].filter((part) => part !== "").join(" · ");
  return (
    <div className="up-next">
      <p className="up-next-head queue-rise" style={stagger(0, 0.45, 0)}>
        <span>Up next</span>
        <span>{note}</span>
      </p>
      {shown.length > 0 ? (
        <Reorder.Group as="ol" axis="y" className="up-next-list" aria-label="Up next" values={drag.values} onReorder={drag.onReorder}>
          <AnimatePresence initial={false}>
            {drag.ids
              .flatMap((id) => byId.get(id) ?? [])
              .flatMap((item, index) => [
                <m.li
                  key={`break-${index}`}
                  className={`queue-break-row${rise}`}
                  style={stagger(Math.min(index, UP_NEXT_SHOWN), 0.5, 0.08)}
                  initial={FOLDED}
                  animate={UNFOLDED}
                  exit={FOLDED}
                  transition={fold}
                >
                  <BreakPill before={item.text} minutes={readBreak(item)} onPick={(picked) => setTimes(item.id, { break_minutes: picked })} />
                </m.li>,
                <DragItem
                  key={item.id}
                  id={item.id}
                  order={drag}
                  name={item.text}
                  className={`up-next-row${rise}`}
                  data-next={index === 0 || undefined}
                  style={stagger(Math.min(index, UP_NEXT_SHOWN), 0.54, 0.08)}
                  initial={FOLDED}
                  animate={UNFOLDED}
                  exit={FOLDED}
                  transition={{ ...fold, layout: SPRINGS.layout }}
                >
                  {dot(item)}
                  <span className="up-next-name">{item.text}</span>
                  <PlanPill name={item.text} minutes={readPlan(item)} onPick={(picked) => setTimes(item.id, { plan_minutes: picked })} className="plan-pill-quiet" />
                  <AnimatePresence initial={false}>
                    {editing && (
                      <m.button
                        type="button"
                        className="queue-delete"
                        aria-label={`Delete ${item.text}`}
                        title="Delete this to-do"
                        onClick={() => onDelete(item.id)}
                        initial={DELETE_HIDDEN}
                        animate={DELETE_SHOWN}
                        exit={DELETE_HIDDEN}
                        transition={fold}
                      >
                        <X size={14} strokeWidth={2} aria-hidden="true" />
                      </m.button>
                    )}
                  </AnimatePresence>
                </DragItem>,
              ])}
          </AnimatePresence>
        </Reorder.Group>
      ) : (
        <p className="up-next-last queue-rise" style={stagger(0, 0.5, 0)}>
          Last one on your list
        </p>
      )}
      <Fold open={editing} transition={fold}>
        <TodoAdd id="queue-new" className="notepad-add" onAdd={onAdd}>
          <span className="notepad-enter" aria-hidden="true">
            ↵
          </span>
        </TodoAdd>
      </Fold>
      {later > 0 && (
        <button type="button" className="up-next-more" aria-expanded="false" onClick={() => setEverything(true)}>
          then {later} more
        </button>
      )}
      {everything && !editing && rest.length > UP_NEXT_SHOWN && (
        <button type="button" className="up-next-more" aria-expanded="true" onClick={() => setEverything(false)}>
          Show fewer
        </button>
      )}
    </div>
  );
}, isSameUpNext);

interface StepProps {
  queue: FocusQueue;
  plan: QueuePlan;
  control: QueueControl;
  now: number;
  motion: DialMotion;
  count: string; // "1 of 4 done" in words, or "" while the pips say it
  editing: boolean; // Edit queue is open: the whole queue left, to reorder, re-time, add to and delete from, while it runs
  onEdit: () => void;
}

// What opens and closes with Edit queue eases its height and opacity together, so everything under it glides instead of
// jumping. dashboard.css clips these top and bottom (.queue-fold, .up-next-row), and a row gets its 44 px from a strut
// instead of a min-height, so a height of 0 really is shut. The × sits in the gutter past the row and only fades, so
// no task's name re-wraps as it comes and goes.
const FOLD = { duration: 0.3, ease: [0.22, 1, 0.36, 1] } as const;
const NO_FOLD = { duration: 0 };
const FOLDED = { opacity: 0, height: 0 };
const UNFOLDED = { opacity: 1, height: "auto" };
const DELETE_HIDDEN = { opacity: 0, scale: 0.6 };
const DELETE_SHOWN = { opacity: 1, scale: 1 };

function Fold({ open, transition, children }: { open: boolean; transition: object; children: ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <m.div className="queue-fold" initial={FOLDED} animate={UNFOLDED} exit={FOLDED} transition={transition}>
          {children}
        </m.div>
      )}
    </AnimatePresence>
  );
}

// What Up next calls, each the same function every render (useSteady), so the list keeps skipping the stopwatch's ticks.
function useListActions(control: QueueControl) {
  const setTimes = useSteady(control.setTimes);
  const setOrder = useSteady((ids: string[]) => void control.act({ action: "order", order: ids }));
  const onDelete = useSteady(control.deleteTodo);
  const onAdd = useSteady(control.addTodo);
  return { setTimes, setOrder, onDelete, onAdd };
}

// Under a running task or a break: Edit queue (Done editing while it's open), next to End the queue when there's
// still something to end.
function QueueFoot({ editing, onEdit, onEnd }: { editing: boolean; onEdit: () => void; onEnd?: () => void }) {
  return (
    <div className="queue-foot">
      <button type="button" className="queue-quiet" aria-pressed={editing} onClick={onEdit}>
        {editing ? "Done editing" : "Edit queue"}
      </button>
      {onEnd != null && (
        <button type="button" className="queue-quiet" onClick={onEnd}>
          End the queue
        </button>
      )}
    </div>
  );
}

const describeStarted = (queue: FocusQueue) => (queue.started_at == null ? "Running" : `Started ${formatTimeOfDay(queue.started_at)}`);
const describeDone = (done: number, total: number) => `${done} of ${total} done`;

// The queue's tasks as pips, top right: one per task in the queue's order, filled once it's done, and named by the
// count they stand for. The pip a finished task's check is still flying to (QueueFlight) waits empty.
function QueuePips({ done, total, landing }: { done: number; total: number; landing: boolean }) {
  const filled = landing ? done - 1 : done;
  return (
    <span className="queue-pips" role="img" aria-label={describeDone(done, total)}>
      {Array.from({ length: total }, (_, index) => (
        <m.span key={index} className="queue-pip" data-done={index < filled || undefined} initial={false} animate={index < filled ? "done" : "todo"} variants={PIP_STATES} transition={{ duration: 0.35 }} />
      ))}
    </span>
  );
}

interface FlightPath {
  left: number; // the dial's middle, inside the queue
  top: number;
  x: number; // from there to the pip's middle
  y: number;
}

// A finished task's check leaving the dial for its pip: a green disc that shrinks along a short arc (it rises fast and
// drifts across late), landing as the Done moment ends and the pip fills. Measured once, when the moment starts.
function QueueFlight({ queue, pip }: { queue: RefObject<HTMLDivElement | null>; pip: number }) {
  const [path, setPath] = useState<FlightPath | null>(null);
  useLayoutEffect(() => {
    const box = queue.current?.getBoundingClientRect();
    const from = queue.current?.querySelector(".dial-check")?.getBoundingClientRect();
    const to = queue.current?.querySelectorAll(".queue-pip")[pip]?.getBoundingClientRect();
    if (box != null && from != null && to != null) {
      const start = { x: from.left + from.width / 2, y: from.top + from.height / 2 };
      setPath({ left: start.x - box.left, top: start.y - box.top, x: to.left + to.width / 2 - start.x, y: to.top + to.height / 2 - start.y });
    }
  }, [queue, pip]);
  const fly = { delay: DONE_MS / 1000 - FLIGHT_S, duration: FLIGHT_S };
  return (
    path != null && (
      <m.span
        className="queue-flight"
        aria-hidden="true"
        style={{ left: path.left, top: path.top }}
        initial={{ x: 0, y: 0, scale: 1, opacity: 0 }}
        animate={{ x: path.x, y: path.y, scale: PIP_PX / FLIGHT_PX, opacity: [0, 1, 1] }}
        transition={{ ...fly, x: { ...fly, ease: "easeIn" }, y: { ...fly, ease: "easeOut" }, opacity: { ...fly, times: [0, 0.15, 1] } }}
      >
        <svg viewBox="0 0 24 24">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </m.span>
    )
  );
}

// Step two: the task on the dial, its stopwatch in the middle, Done and Pause under it, then what's up next.
function QueueTask({ queue, plan, control, now, motion, count, editing, onEdit }: StepProps) {
  const { running, rest } = plan;
  const listActions = useListActions(control);
  const planMinutes = running == null ? 0 : readPlan(running);
  const dial = readDial(control.elapsed, planMinutes * 60);
  const over = dial.overS > 0;
  // One warm ripple when the plan runs out while you watch; none when the page opens already past it.
  const [wasOver, setWasOver] = useState(over);
  const [ripple, setRipple] = useState(false);
  if (over !== wasOver) {
    setWasOver(over);
    setRipple(over);
  }
  let planText = planMinutes > 0 ? `of ${formatCompactMinutes(planMinutes)}` : "Set time";
  if (queue.paused) {
    planText = planMinutes > 0 ? `Paused · of ${formatCompactMinutes(planMinutes)}` : "Paused";
  } else if (over) {
    planText = `+${formatClock(dial.overS)} over`;
  }
  const name = running?.text ?? "Finishing up";
  return (
    <>
      <QueueSub left={describeStarted(queue)} right={count} />
      <p className="dial-title queue-swap">
        {running != null && dot(running)}
        <span className="dial-title-text">{name}</span>
      </p>
      <TaskDial progress={dial.progress} overShare={dial.overShare} over={over} paused={queue.paused} ripple={ripple} minute={Math.floor(control.elapsed / 60)} motion={motion}>
        <StateTimer seconds={control.elapsed} className="dial-timer" label={`${formatClock(control.elapsed)} on ${name}`} />
        {running != null && <PlanPill name={running.text} minutes={planMinutes} onPick={(picked) => control.setTimes(running.id, { plan_minutes: picked })} text={planText} className="plan-pill-dial" />}
      </TaskDial>
      <EndChip plan={plan} now={now} />
      <div className="dial-actions queue-rise" style={stagger(0, 0.35, 0)}>
        <button type="button" className="dial-button dial-button-done" onClick={() => void control.act({ action: "done", next: rest[0]?.id ?? null })}>
          <span className="dial-button-face" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </span>
          Done
        </button>
        <button type="button" className="dial-button" onClick={() => void control.act({ action: queue.paused ? "resume" : "pause" })}>
          <span className="dial-button-face" aria-hidden="true">
            {queue.paused ? (
              <svg viewBox="0 0 24 24">
                <path className="dial-play" d="M8 5.5v13l10-6.5z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24">
                <path d="M9 6v12M15 6v12" />
              </svg>
            )}
          </span>
          {queue.paused ? "Resume" : "Pause"}
        </button>
      </div>
      <UpNext rest={rest} untimed={rest.filter((item) => readPlan(item) === 0).length} editing={editing} {...listActions} />
      <QueueFoot editing={editing} onEdit={onEdit} onEnd={() => void control.act({ action: "end" })} />
    </>
  );
}

// Between two tasks: the dial drains while you breathe, then the next task waits on a card with Start next.
function QueueBreak({ queue, plan, control, now, motion, count, editing, onEdit }: StepProps) {
  const reduced = useReducedMotionConfig();
  const { draft, planOf } = useTimeDrafts();
  const listActions = useListActions(control);
  const { rest } = plan;
  const next = rest.length > 0 ? rest[0] : null;
  const breakMinutes = next == null ? 0 : readBreak(next);
  const left = Math.max(0, breakMinutes * 60 - control.elapsed);
  const resting = left > 0;
  const later = rest.length - 1;
  const done = queue.finished.length;
  const startNext = () => {
    if (next != null) {
      void control.act({ action: "start", id: next.id });
    }
  };
  return (
    <>
      <QueueSub left={describeStarted(queue)} right={count} />
      <p className="dial-title queue-swap">Break</p>
      <BreakDial left={breakMinutes > 0 ? left / (breakMinutes * 60) : 0} breathing={resting} motion={motion}>
        {resting ? (
          <>
            <span className="dial-breathe-words" aria-hidden="true">
              <span>Breathe in</span>
              <span>Breathe out</span>
            </span>
            <StateTimer seconds={left} className="dial-timer dial-timer-break" label={`${formatClock(left)} left of your break`} />
            <p className="dial-note">left of a {formatCompactMinutes(breakMinutes)} break</p>
          </>
        ) : (
          <>
            <p className="dial-over-title">Break’s over</p>
            <p className="dial-note dial-over-note">Start whenever you’re ready</p>
          </>
        )}
      </BreakDial>
      {next != null ? (
        <div className="next-card queue-rise" style={stagger(0, 0.2, 0)}>
          <p className="next-card-head">
            <span>Up next</span>
            <PlanPill name={next.text} minutes={readPlan(next)} onPick={(picked) => control.setTimes(next.id, { plan_minutes: picked })} className="plan-pill-quiet" />
          </p>
          <p className="next-card-name">
            {dot(next)}
            <span className="dial-title-text">{next.text}</span>
          </p>
          {readPlan(next) === 0 && (
            <div className="queue-ask">
              <span>How long will “{next.text}” take?</span>
              <TimeField name={next.text} minutes={0} onDraft={draft(next.id)} onSave={(picked) => control.setTimes(next.id, { plan_minutes: picked })} />
            </div>
          )}
          <button type="button" className="button button-ink button-block next-card-go" data-ready={!resting || undefined} disabled={planOf(next) === 0} onClick={startNext}>
            Start next
          </button>
        </div>
      ) : (
        <button type="button" className="button button-ink button-block next-card-go queue-rise" onClick={() => void control.act({ action: "end" })}>
          {done > 0 ? "See your summary" : "Close the queue"}
        </button>
      )}
      {next != null && (
        <p className="dial-later queue-rise" style={stagger(0, 0.3, 0)}>
          {later > 0 ? (
            <>
              then {later} more · all done around <EndTime at={plan.endsAt ?? now} />
            </>
          ) : (
            "Last one, then you’re done"
          )}
        </p>
      )}
      <Fold open={editing} transition={reduced ? NO_FOLD : FOLD}>
        <UpNext rest={rest} untimed={rest.filter((item) => readPlan(item) === 0).length} editing {...listActions} />
      </Fold>
      <QueueFoot editing={editing} onEdit={onEdit} onEnd={next != null ? () => void control.act({ action: "end" }) : undefined} />
    </>
  );
}

// Done, for a moment: the dial sweeps shut into a check before the break (or the summary) takes its place.
function QueueDone({ entry, last }: { entry: QueueFinished; last: boolean }) {
  const planS = entry.plan_minutes * 60;
  return (
    <div className="queue-done-moment" role="status">
      <p className="dial-title dial-title-leaving">
        {dot(entry)}
        <span className="dial-title-text">{entry.text}</span>
      </p>
      <DoneDial from={planS > 0 ? Math.min(1, entry.spent_s / planS) : 0} />
      <p className="dial-done-note">{last ? "That was the last one" : `Done · ${formatClock(entry.spent_s)} · break next`}</p>
    </div>
  );
}

// Step three: the dial redrawn as the whole queue with the total counting up, then planned against spent per task.
function QueueSummary({ queue, count, onNew, onClose }: { queue: FocusQueue; count: string; onNew: () => void; onClose: () => void }) {
  const reduced = useReducedMotionConfig();
  const summary = summarizeQueue(queue);
  const [counted, setCounted] = useState(reduced ? summary.focusS : 0);
  useEffect(() => {
    const timer = window.setTimeout(() => setCounted(summary.focusS), 450);
    return () => window.clearTimeout(timer);
  }, [summary.focusS]);
  const longest = Math.max(1, ...queue.finished.map((entry) => Math.max(entry.spent_s, entry.plan_minutes * 60)));
  const stats = [
    { label: "Planned", value: formatDuration(summary.plannedS), over: false },
    { label: summary.overS < 0 ? "Under" : "Over", value: describeOver(summary.overS), over: summary.overS >= 60 },
    { label: "Breaks", value: formatDuration(summary.breakS), over: false },
  ];
  return (
    <>
      <QueueSub left={queue.ended_at == null ? "Finished" : `Finished ${formatTimeOfDay(queue.ended_at)}`} right={count} />
      <p className="dial-title queue-swap">All done</p>
      <p className="dial-title-sub queue-rise" style={stagger(0, 0.06, 0)}>
        {countTasks(summary.count)}, start to finish
      </p>
      <SummaryDial parts={layoutSummaryRing(queue.finished, DIAL_C, 6)}>
        <StateTimer seconds={counted} className="dial-timer dial-total" label={formatClock(summary.focusS)} />
        <p className="dial-note">focused on this queue</p>
      </SummaryDial>
      <dl className="queue-stats">
        {stats.map((stat, index) => (
          <div key={stat.label} className="queue-rise" style={stagger(index, 1.1, 0.07)}>
            <dt>{stat.label}</dt>
            <dd data-over={stat.over || undefined}>{stat.value}</dd>
          </div>
        ))}
      </dl>
      <ul className="queue-report" aria-label="Each task">
        {queue.finished.map((entry, index) => {
          const overS = entry.spent_s - entry.plan_minutes * 60;
          const style = { "--spent-share": entry.spent_s / longest, "--plan-share": (entry.plan_minutes * 60) / longest, "--bar-delay": `${(1.45 + index * 0.07).toFixed(2)}s`, ...stagger(index, 1.3, 0.07) } as CSSProperties;
          return (
            <li key={entry.id} className="queue-report-row queue-rise" style={style} data-over={overS >= 60 || undefined}>
              <span className="queue-report-top">
                <span className="queue-report-name">
                  {dot(entry)}
                  <span className="dial-title-text">{entry.text}</span>
                </span>
                <span className="queue-report-time">
                  <span className="queue-report-delta">{describeOver(overS)}</span>
                  <span>{formatCompactMinutes(Math.round(entry.spent_s / 60))}</span>
                </span>
              </span>
              <span className="queue-report-bar" aria-hidden="true">
                <span className="queue-report-fill" />
                <span className="queue-report-mark" />
              </span>
            </li>
          );
        })}
      </ul>
      <div className="queue-actions queue-actions-even queue-rise" style={stagger(0, 1.6, 0)}>
        <button type="button" className="button button-ink" onClick={onNew}>
          New queue
        </button>
        <button type="button" className="button button-line" onClick={onClose}>
          Close
        </button>
      </div>
    </>
  );
}

interface FinishedMoment {
  entry: QueueFinished;
  last: boolean;
}

// A task that was on the stopwatch just got finished (Done here, or checked off anywhere): the closing dial's moment,
// for DONE_MS. Never with reduced motion, and never for a queue that was already past it when the page opened.
function useFinishedMoment(queue: FocusQueue): FinishedMoment | null {
  const reduced = useReducedMotionConfig();
  const [seen, setSeen] = useState({ count: queue.finished.length, phase: queue.phase });
  const [moment, setMoment] = useState<FinishedMoment | null>(null);
  if (queue.finished.length !== seen.count || queue.phase !== seen.phase) {
    const entry = queue.finished.length > seen.count && seen.phase === "task" ? queue.finished.at(-1) : undefined;
    setSeen({ count: queue.finished.length, phase: queue.phase });
    setMoment(entry == null || reduced ? null : { entry, last: queue.phase === "done" });
  }
  useEffect(() => {
    const timer = moment == null ? undefined : window.setTimeout(() => setMoment(null), DONE_MS);
    return () => window.clearTimeout(timer);
  }, [moment]);
  return moment;
}

// Whether you're setting a queue up: the frame keeps it, so it's still there after you switch the panel to To-dos to add
// one, close the sheet, or go to the Desk and back. A reload starts over.
export interface QueueSetup {
  settingUp: boolean;
  setSettingUp: (settingUp: boolean) => void;
}

interface QueueContentsProps {
  control: QueueControl;
  order: TodoItem[]; // the queue's order (lib/focusQueue listQueueOrder)
  now: number;
  setup: QueueSetup;
  motion?: DialMotion; // the panel opening from its strip, or folding into it
}

// The focus queue, whichever step it's at: the way in, setting the times, the dial, the break, and the summary.
export function QueueContents({ control, order, now, setup, motion = null }: QueueContentsProps) {
  const { queue } = control;
  const { settingUp, setSettingUp } = setup;
  // A queue started somewhere else (another tab) ends this setup, so its summary closing doesn't bring it back.
  useEffect(() => {
    if (queue.phase !== "off" && queue.phase !== "done") {
      setSettingUp(false);
    }
  }, [queue.phase, setSettingUp]);
  const finished = useFinishedMoment(queue);
  const plan = planQueue(queue, order, control.elapsed, now);
  // Edit queue stays open from task to break and back, and closes with the queue.
  const [editing, setEditing] = useState(false);
  if (editing && (queue.phase === "off" || queue.phase === "done")) {
    setEditing(false);
  }
  const edit = { editing, onEdit: () => setEditing(!editing) };
  const box = useRef<HTMLDivElement>(null);
  // Every task this queue has: done, on the stopwatch and still to come. A finished queue is just what got done.
  const done = queue.finished.length;
  const total = queue.phase === "done" ? done : done + plan.rest.length + (plan.running == null ? 0 : 1);
  const pips = queue.phase !== "off" && total <= PIPS_MAX;
  const count = pips ? "" : describeDone(done, total);
  const close = async () => {
    await control.act({ action: "close" });
  };
  let view = <QueueStart count={order.length} onBegin={() => setSettingUp(true)} />;
  if (finished != null) {
    view = <QueueDone entry={finished.entry} last={finished.last} />;
  } else if (queue.phase === "task") {
    view = <QueueTask key={queue.task_id} queue={queue} plan={plan} control={control} now={now} motion={motion} count={count} {...edit} />;
  } else if (queue.phase === "break") {
    view = <QueueBreak key={`break-${queue.finished.length}`} queue={queue} plan={plan} control={control} now={now} motion={motion} count={count} {...edit} />;
  } else if (queue.phase === "done") {
    view = <QueueSummary queue={queue} count={count} onNew={() => void close().then(() => setSettingUp(true))} onClose={() => void close()} />;
  } else if (settingUp) {
    view = <QueueSetup order={order} control={control} now={now} onCancel={() => setSettingUp(false)} />;
  }
  return (
    <div ref={box} className="queue" data-phase={queue.phase} data-pips={pips || undefined} data-leaving={motion === "leave" || undefined}>
      {pips && <QueuePips done={done} total={total} landing={finished != null} />}
      {view}
      {pips && finished != null && <QueueFlight key={done} queue={box} pip={done - 1} />}
    </div>
  );
}

// The folded strip's FocusQ button: a little ring that lands as the panel folds, filling against the running task's
// time (amber once over) or draining through a break, and how far in it is.
export function QueueStripButton({ control, order, onOpen }: { control: QueueControl; order: TodoItem[]; onOpen: () => void }) {
  const { queue, elapsed } = control;
  const running = queue.phase === "task" ? order.find((item) => item.id === queue.task_id) : undefined;
  const planS = running == null ? 0 : readPlan(running) * 60;
  const over = planS > 0 && elapsed > planS;
  const next = queue.phase === "break" ? order[0] : undefined;
  const breakS = next == null ? 0 : readBreak(next) * 60;
  let label = "FocusQ";
  let name = "Open the focus queue";
  let share: number | null = null;
  if (running != null) {
    label = over ? `+${Math.ceil((elapsed - planS) / 60)}m` : `${Math.floor(elapsed / 60)}m`;
    name = `Open the focus queue: ${formatClock(elapsed)} on ${running.text}`;
    share = planS > 0 ? elapsed / planS : 0;
  } else if (queue.phase === "break") {
    label = "Break";
    name = "Open the focus queue: on a break";
    share = breakS > 0 ? Math.max(0, breakS - elapsed) / breakS : 0;
  } else if (queue.phase === "done") {
    label = "Done";
    name = "Open the focus queue: all done";
    share = 1;
  }
  return (
    <button type="button" className="strip-app" aria-label={name} onClick={onOpen} data-over={over || undefined} data-phase={queue.phase}>
      <span className="strip-app-icon">{share == null ? <QueueIcon size={26} /> : <MiniRing share={share} />}</span>
      <span className="strip-app-label">{label}</span>
    </button>
  );
}
