import { listNotepad } from "@/lib/todos";
import type { FocusQueue, Priority, QueueFinished, TodoItem, Todos } from "@/lib/types";

// The menu of times (the Dial board's setup, FocusQ.dc.html): every 5 minutes up to an hour, then whole hours to 6, with
// nothing between 1h and 2h (a typed 1:30 still works).
export const PLAN_OPTIONS = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 120, 180, 240, 300, 360];
export const BREAK_OPTIONS = [0, 5, 10, 15, 20, 25, 30, 45, 60];
export const PLAN_MAX_MINUTES = 12 * 60; // focus/todos.py's PLAN_MAX_MINUTES: a typed time can go past the list

export const OFF_QUEUE: FocusQueue = { phase: "off", task_id: null, elapsed_s: null, paused: false, started_at: null, ended_at: null, break_s: 0, finished: [], order: [] };

export const readPlan = (item: TodoItem) => item.plan_minutes ?? 0;
export const readBreak = (item: TodoItem) => item.break_minutes ?? 5;

// "30m", "1h", "1h 30m".
export function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  const text = hours === 0 ? `${rest}m` : rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
  return text;
}

// The time field's "0:30", empty while there's no time.
export function formatPlanField(minutes: number): string {
  const text = minutes > 0 ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}` : "";
  return text;
}

// What you typed in a time field: "1:30" or "1:" (hours and minutes), or "45" (minutes). null when it isn't a time
// from a minute to 12 hours.
export function readPlanText(text: string): number | null {
  const typed = text.trim();
  const colon = /^(\d{1,2}):(\d{0,2})$/.exec(typed);
  const minutes = colon != null ? Number(colon[1]) * 60 + Number(colon[2] || "0") : /^\d{1,3}$/.test(typed) ? Number(typed) : 0;
  const plan = minutes > 0 && minutes <= PLAN_MAX_MINUTES ? minutes : null;
  return plan;
}

// The queue's own order (FocusQueue.order, once you've dragged a task somewhere else in it) over the notepad's: the
// to-dos it has in that order, whatever their priorities, and each one it doesn't (added since, or shown again) right
// after the one before it on the notepad.
export function applyQueueOrder(notepad: TodoItem[], saved: string[]): TodoItem[] {
  const kept = saved.flatMap((id) => notepad.filter((item) => item.id === id));
  const placed = notepad.reduce<TodoItem[]>((list, item, index) => {
    const at = index === 0 ? 0 : list.indexOf(notepad[index - 1]) + 1; // everything before it on the notepad is placed
    return list.includes(item) ? list : [...list.slice(0, at), item, ...list.slice(at)];
  }, kept);
  return placed;
}

// The queue's order: the notepad's, top to bottom (what you're working on, then high to none), or the one you dragged
// it into (saved), plus the task on the stopwatch if the notepad doesn't show its priority.
export function listQueueOrder(todos: Todos, shown: Record<Priority, boolean>, kept: string[], taskId: string | null, saved: string[]): TodoItem[] {
  const { current, rows } = listNotepad(todos, shown, kept);
  const listed = applyQueueOrder(current != null ? [current, ...rows] : rows, saved);
  const running = todos.open.find((item) => item.id === taskId);
  const order = running != null && !listed.includes(running) ? [running, ...listed] : listed;
  return order;
}

// What's on the stopwatch now, with what follows it.
export interface QueuePlan {
  running: TodoItem | null; // the task on the stopwatch (null on a break, in setup and after)
  rest: TodoItem[]; // everything after it: during a break, the first is next
  endsAt: number | null; // "All done around", in epoch seconds; null when there's nothing left to time
  untimed: number; // how many of what's left have no time yet, so they're not in endsAt
  slipMinutes: number; // how long the queue's tasks ran over their times so far
}

// Where the queue is against the clock. order is every open to-do in the queue's order (listQueueOrder); elapsed is the
// stopwatch as it is now.
export function planQueue(queue: FocusQueue, order: TodoItem[], elapsed: number, now: number): QueuePlan {
  const running = queue.phase === "task" ? (order.find((item) => item.id === queue.task_id) ?? null) : null;
  const rest = order.filter((item) => item.id !== queue.task_id);
  const left = running != null ? [running, ...rest] : rest;
  // Minutes still to go: what's left of the running task or break, then each task after it with the break before it.
  const runningLeft = running != null ? Math.max(0, readPlan(running) * 60 - elapsed) / 60 : 0;
  const breakLeft = queue.phase === "break" && rest.length > 0 ? Math.max(0, readBreak(rest[0]) * 60 - elapsed) / 60 : 0;
  const after = rest.reduce((sum, item, index) => sum + readPlan(item) + (index === 0 && queue.phase !== "task" ? 0 : readBreak(item)), 0);
  const overNow = running != null ? Math.max(0, elapsed - readPlan(running) * 60) : 0;
  const overBefore = queue.finished.reduce((sum, entry) => sum + Math.max(0, entry.spent_s - entry.plan_minutes * 60), 0);
  const plan = {
    running,
    rest,
    endsAt: left.length > 0 ? now + (runningLeft + breakLeft + after) * 60 : null,
    untimed: left.filter((item) => readPlan(item) === 0).length,
    slipMinutes: Math.round((overNow + overBefore) / 60),
  };
  return plan;
}

export interface QueueSummary {
  count: number;
  focusS: number; // on the queue's tasks, breaks left out
  plannedS: number;
  overS: number; // focusS - plannedS: below 0 when it took less than planned
  breakS: number;
}

export function summarizeQueue(queue: FocusQueue): QueueSummary {
  const focusS = queue.finished.reduce((sum, entry) => sum + entry.spent_s, 0);
  const plannedS = queue.finished.reduce((sum, entry) => sum + entry.plan_minutes * 60, 0);
  const summary = { count: queue.finished.length, focusS, plannedS, overS: focusS - plannedS, breakS: queue.break_s };
  return summary;
}

// "+11m", "−3m" or "on time": a task's time against its plan, to the minute.
export function describeOver(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const text = minutes > 0 ? `+${formatMinutes(minutes)}` : minutes < 0 ? `−${formatMinutes(-minutes)}` : "on time";
  return text;
}

// The dial (FocusQ's Dial board): its arc fills against the task's planned time, and past it a warm outer ring fills
// once over OVER_LAP_S, then stays full.
export const OVER_LAP_S = 10 * 60;

export interface DialReading {
  progress: number; // 0 to 1: the arc against the planned time, 0 when there's none
  overS: number; // how far past the planned time
  overShare: number; // 0 to 1: the outer ring
}

export function readDial(elapsed: number, planS: number): DialReading {
  const overS = planS > 0 ? Math.max(0, elapsed - planS) : 0;
  const reading = { progress: planS > 0 ? Math.min(elapsed / planS, 1) : 0, overS, overShare: Math.min(overS / OVER_LAP_S, 1) };
  return reading;
}

// One stretch of a ring, as an SVG dash: how long, and how far round from the top it starts.
export interface RingPart {
  length: number;
  offset: number;
  over: boolean; // the summary's amber part, past the plan
}

// Setup's little ring: one part per to-do as big as its time, with a gap after each one that has a time.
export function layoutPlanRing(minutes: number[], circumference: number, gap: number): RingPart[] {
  const timed = minutes.filter((value) => value > 0);
  const sum = timed.reduce((total, value) => total + value, 0);
  const usable = circumference - gap * timed.length;
  const parts = minutes.reduce<RingPart[]>((placed, value) => {
    const last = placed.at(-1);
    const offset = last == null ? 0 : last.offset + last.length + (last.length > 0 ? gap : 0);
    return [...placed, { length: sum > 0 ? (value / sum) * usable : 0, offset, over: false }];
  }, []);
  return parts;
}

// All done's ring: one part per finished task as big as the time it took, its time past the plan (and 30 s of slack)
// split off in amber, with a gap after each task.
export function layoutSummaryRing(finished: QueueFinished[], circumference: number, gap: number): RingPart[] {
  const total = finished.reduce((sum, entry) => sum + entry.spent_s, 0);
  const usable = circumference - gap * finished.length;
  const placed = finished.reduce<{ parts: RingPart[]; at: number }>(
    (sofar, entry) => {
      const length = total > 0 ? (entry.spent_s / total) * usable : usable / finished.length;
      const planned = total > 0 ? Math.min(length, ((entry.plan_minutes * 60) / total) * usable) : length;
      const ranOver = entry.plan_minutes > 0 && entry.spent_s > entry.plan_minutes * 60 + 30;
      const work = ranOver ? planned : length;
      const parts = [...sofar.parts, { length: work, offset: sofar.at, over: false }];
      return { parts: ranOver ? [...parts, { length: length - work, offset: sofar.at + work, over: true }] : parts, at: sofar.at + length + gap };
    },
    { parts: [], at: 0 },
  );
  return placed.parts;
}
