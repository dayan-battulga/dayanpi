import { describe, expect, it } from "vitest";
import { OFF_QUEUE, PLAN_OPTIONS, applyQueueOrder, describeOver, formatMinutes, formatPlanField, layoutPlanRing, layoutSummaryRing, listQueueOrder, planQueue, readDial, readPlanText, summarizeQueue } from "@/lib/focusQueue";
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

  it("offers every 5 minutes to an hour, then jumps straight to whole hours (no 1h 30m)", () => {
    expect(PLAN_OPTIONS.slice(10).map(formatMinutes)).toEqual(["55m", "1h", "2h", "3h", "4h", "5h", "6h"]);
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
    expect(listQueueOrder(todos, SHOW_EVERY_PRIORITY, [], null, []).map((item) => item.id)).toEqual(["c", "b", "d", "a"]);
  });

  it("goes in the order you dragged it into once you have, whatever the priorities", () => {
    expect(listQueueOrder(todos, SHOW_EVERY_PRIORITY, [], null, ["a", "c", "d", "b"]).map((item) => item.id)).toEqual(["a", "c", "d", "b"]);
  });

  it("leaves out what the notepad hides, but never the task on the stopwatch", () => {
    const onlyHigh = { high: true, medium: false, low: false, none: false };
    expect(listQueueOrder({ ...todos, current: null }, onlyHigh, [], "a", []).map((item) => item.id)).toEqual(["a", "b", "d"]);
    expect(listQueueOrder({ ...todos, current: null }, onlyHigh, [], "a", ["d", "a", "c", "b"]).map((item) => item.id)).toEqual(["a", "d", "b"]);
  });
});

describe("applyQueueOrder", () => {
  const notepad = ["c", "b", "d", "a"].map((id) => task(id, 0));
  const ids = (items: TodoItem[]) => items.map((item) => item.id);

  it("is the notepad's order until you've dragged it", () => {
    expect(ids(applyQueueOrder(notepad, []))).toEqual(["c", "b", "d", "a"]);
  });

  it("drops what's no longer on the notepad and fits what's new in after the one before it there", () => {
    expect(ids(applyQueueOrder(notepad, ["a", "gone", "b"]))).toEqual(["c", "a", "b", "d"]);
    expect(ids(applyQueueOrder(notepad, ["d", "c"]))).toEqual(["d", "a", "c", "b"]);
    expect(ids(applyQueueOrder([task("new", 0), ...notepad], ["a", "d", "b", "c"]))).toEqual(["new", "a", "d", "b", "c"]);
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

describe("the dial", () => {
  it("fills against the planned time, then fills a warm lap over ten minutes past it and stays full", () => {
    expect(readDial(900, 1800)).toEqual({ progress: 0.5, overS: 0, overShare: 0 });
    expect(readDial(2100, 1800)).toEqual({ progress: 1, overS: 300, overShare: 0.5 });
    expect(readDial(4000, 1800)).toEqual({ progress: 1, overS: 2200, overShare: 1 });
    expect(readDial(600, 0)).toEqual({ progress: 0, overS: 0, overShare: 0 }); // no time: nothing to fill against
  });

  it("splits setup's ring by each time, with a gap after each one that has a time", () => {
    const parts = layoutPlanRing([30, 0, 90], 100, 4);
    expect(parts.map((part) => part.length)).toEqual([23, 0, 69]);
    expect(parts.map((part) => part.offset)).toEqual([0, 27, 27]);
    expect(layoutPlanRing([0, 0], 100, 4).map((part) => part.length)).toEqual([0, 0]);
  });

  it("splits All done's ring by the time each task took, with what ran past its plan in amber", () => {
    const finished = [
      { id: "a", text: "a", priority: "none" as const, plan_minutes: 10, spent_s: 1200 },
      { id: "b", text: "b", priority: "none" as const, plan_minutes: 30, spent_s: 1200 },
    ];
    const parts = layoutSummaryRing(finished, 120, 10);
    expect(parts).toEqual([
      { length: 25, offset: 0, over: false },
      { length: 25, offset: 25, over: true },
      { length: 50, offset: 60, over: false },
    ]);
  });
});
