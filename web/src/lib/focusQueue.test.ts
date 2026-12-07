import { describe, expect, it } from "vitest";
import { OFF_QUEUE, describeOver, formatMinutes, formatPlanField, listQueueOrder, planQueue, readPlanText, summarizeQueue } from "@/lib/focusQueue";
import { SHOW_EVERY_PRIORITY } from "@/lib/todos";
import type { FocusQueue, TodoItem, Todos } from "@/lib/types";

const NOW = 1_800_000_000;
const task = (id: string, plan: number, rest = 5, priority: TodoItem["priority"] = "none"): TodoItem => ({
  id,
  text: id,
  seconds: 0,
  done_at: null,
  priority,
  plan_minutes: plan,
  break_minutes: rest,
});

describe("times", () => {
  it("reads what you type: hours and minutes, or plain minutes, from a minute to 12 hours", () => {
    expect(["1:30", "1:", "0:45", "45", "720", "12:00"].map(readPlanText)).toEqual([90, 60, 45, 45, 720, 720]);
    expect(["", "0", "0:00", "12:01", "721", "1:2:3", "abc", "-5", "1.5"].map(readPlanText)).toEqual([null, null, null, null, null, null, null, null, null]);
  });

  it("writes times the way the mockups do", () => {
    expect([5, 60, 90, 360, 125].map(formatMinutes)).toEqual(["5m", "1h", "1h 30m", "6h", "2h 5m"]);
    expect([0, 5, 90].map(formatPlanField)).toEqual(["", "0:05", "1:30"]);
    expect([660, -180, 20, 0].map(describeOver)).toEqual(["+11m", "−3m", "on time", "on time"]);
  });
});

describe("planQueue", () => {
  it("in setup, adds every time and every break but the first", () => {
    const plan = planQueue(OFF_QUEUE, [task("a", 30), task("b", 45, 10), task("c", 15)], 0, NOW);
    expect(plan.endsAt).toBe(NOW + (30 + 10 + 45 + 5 + 15) * 60);
    expect(plan.untimed).toBe(0);
  });

  it("while a task runs: what's left of it, then each task after with its break, and running over pushes the end later", () => {
    const queue: FocusQueue = { ...OFF_QUEUE, phase: "task", task_id: "a", elapsed_s: 600 };
    const order = [task("a", 30), task("b", 45, 10)];
    expect(planQueue(queue, order, 600, NOW).endsAt).toBe(NOW + (20 + 10 + 45) * 60);
    const over = planQueue(queue, order, 40 * 60, NOW);
    expect(over.endsAt).toBe(NOW + (10 + 45) * 60);
    expect(over.slipMinutes).toBe(10);
    expect(over.running?.id).toBe("a");
    expect(over.rest.map((item) => item.id)).toEqual(["b"]);
  });

  it("counts what earlier tasks ran over, and leaves untimed ones out of the end with a count", () => {
    const queue: FocusQueue = {
      ...OFF_QUEUE,
      phase: "task",
      task_id: "b",
      finished: [{ id: "a", text: "a", priority: "none", plan_minutes: 30, spent_s: 41 * 60 }],
    };
    const plan = planQueue(queue, [task("b", 45), task("new", 0, 5)], 60, NOW);
    expect(plan.slipMinutes).toBe(11);
    expect(plan.untimed).toBe(1);
    expect(plan.endsAt).toBe(NOW + (44 + 5) * 60);
  });

  it("on a break: what's left of the break before the next one, then the rest", () => {
    const queue: FocusQueue = { ...OFF_QUEUE, phase: "break", elapsed_s: 120 };
    const plan = planQueue(queue, [task("b", 45, 10), task("c", 15)], 120, NOW);
    expect(plan.running).toBeNull();
    expect(plan.endsAt).toBe(NOW + (8 + 45 + 5 + 15) * 60);
    expect(planQueue(queue, [], 120, NOW).endsAt).toBeNull();
  });
});

describe("listQueueOrder", () => {
  const todos: Todos = { current: "c", open: [task("a", 0, 5, "low"), task("b", 0, 5, "high"), task("c", 0, 5, "none"), task("d", 0, 5, "high")], done: [] };

  it("goes in the notepad's order: what you're working on, then high to none in the list's order", () => {
    expect(listQueueOrder(todos, SHOW_EVERY_PRIORITY, [], null).map((item) => item.id)).toEqual(["c", "b", "d", "a"]);
  });

  it("leaves out what the notepad hides, but never the task on the stopwatch", () => {
    const onlyHigh = { high: true, medium: false, low: false, none: false };
    expect(listQueueOrder({ ...todos, current: null }, onlyHigh, [], "a").map((item) => item.id)).toEqual(["a", "b", "d"]);
  });
});

it("sums up a queue: time on its tasks, planned, over and breaks", () => {
  const queue: FocusQueue = {
    ...OFF_QUEUE,
    phase: "done",
    break_s: 900,
    finished: [
      { id: "a", text: "a", priority: "high", plan_minutes: 30, spent_s: 41 * 60 },
      { id: "b", text: "b", priority: "high", plan_minutes: 45, spent_s: 42 * 60 },
    ],
  };
  expect(summarizeQueue(queue)).toEqual({ count: 2, focusS: 83 * 60, plannedS: 75 * 60, overS: 8 * 60, breakS: 900 });
});
