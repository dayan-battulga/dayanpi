import { listNotepad } from "@/lib/todos";
import type { FocusQueue, Priority, TodoItem, Todos } from "@/lib/types";

// Setup's list of times (FocusQ's Setup.dc.html): every 5 minutes up to an hour, then 1h 30m and whole hours to 6.
export const PLAN_OPTIONS = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 90, 120, 180, 240, 300, 360];
export const BREAK_OPTIONS = [0, 5, 10, 15, 20, 25, 30, 45, 60];
export const PLAN_MAX_MINUTES = 12 * 60; // focus/todos.py's PLAN_MAX_MINUTES: a typed time can go past the list

export const OFF_QUEUE: FocusQueue = { phase: "off", task_id: null, elapsed_s: null, paused: false, started_at: null, ended_at: null, break_s: 0, finished: [] };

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

// The queue's order: the notepad's, top to bottom (what you're working on, then high to none), plus the task on the
// stopwatch if the notepad doesn't show its priority.
export function listQueueOrder(todos: Todos, shown: Record<Priority, boolean>, kept: string[], taskId: string | null): TodoItem[] {
  const { current, rows } = listNotepad(todos, shown, kept);
  const listed = current != null ? [current, ...rows] : rows;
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

// Where the queue is against the clock. order is every open to-do in the notepad's order (lib/todos listNotepad's
// current and rows); elapsed is the stopwatch as it is now.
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
