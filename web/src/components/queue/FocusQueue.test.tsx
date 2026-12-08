import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MotionConfig } from "motion/react";
import { MemoryRouter } from "react-router";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "@/App";
import { WIDE_QUERY } from "@/hooks/useMediaQuery";
import { OFF_QUEUE } from "@/lib/focusQueue";
import type { FocusQueue, FocusStatus, TodoItem, Todos } from "@/lib/types";
import { answer, serveApi, type Route } from "@/test/fakeApi";
import { FakeEventSource } from "@/test/fakeStream";
import { OWNER, makeFocus, makeSeat, makeSnapshot } from "@/test/fixtures";

vi.mock("@/lib/navigation", () => ({ loadPage: vi.fn() }));

const realMatchMedia = window.matchMedia;
const item = (id: string, text: string, priority: TodoItem["priority"], plan = 0, rest = 5): TodoItem => ({
  id,
  text,
  seconds: 0,
  done_at: null,
  priority,
  plan_minutes: plan,
  break_minutes: rest,
});
const LIST: Todos = {
  current: null,
  open: [item("t1", "Lab report outline", "none"), item("t2", "Problem set 3", "high"), item("t3", "Email TA about lab grade", "medium"), item("t4", "CS 571 project demo", "high")],
  done: [],
};
const TIMED: Todos = { ...LIST, open: [item("t1", "Lab report outline", "none", 30), item("t2", "Problem set 3", "high", 30), item("t3", "Email TA about lab grade", "medium", 15), item("t4", "CS 571 project demo", "high", 45, 10)] };

function openQueue(focus: Partial<FocusStatus>, routes: Record<string, Route> = {}, reducedMotion: "never" | "always" = "never") {
  window.matchMedia = (asked: string) => ({ ...realMatchMedia(asked), matches: asked === WIDE_QUERY });
  window.localStorage.setItem("dayanpi.room-panel", "queue");
  const sent = serveApi({ "GET /api/me": answer({ user: OWNER }), "GET /api/focus": answer({ segments: [] }), ...routes });
  render(
    <MotionConfig reducedMotion={reducedMotion}>
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>
    </MotionConfig>,
  );
  const send = (changes: Partial<FocusStatus>) => FakeEventSource.latest?.send({ ...makeSnapshot(makeFocus({ todos: LIST, ...focus, ...changes })), room: { seats: [makeSeat()] } });
  send({});
  return { sent, send, user: userEvent.setup() };
}

const running = (changes: Partial<FocusQueue>): FocusQueue => ({ ...OFF_QUEUE, phase: "task", task_id: "t2", elapsed_s: 0, started_at: Date.now() / 1000 - 60, ...changes });
const panelOf = () => screen.findByRole("complementary", { name: "Focus queue" });
// The progress pips, as [how many, how many filled], found by the count they're named for.
const readPips = (panel: HTMLElement, name: string) => {
  const pips = within(panel).getByRole("img", { name });
  return [pips.querySelectorAll(".queue-pip").length, pips.querySelectorAll(".queue-pip[data-done]").length];
};

beforeEach(() => {
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.matchMedia = realMatchMedia;
  window.localStorage.clear();
  toast.dismiss();
});

it("starts empty, then asks for a time for every to-do in the notepad's order before Start unlocks", async () => {
  const replies = { "PATCH /api/todos/t2": answer({ todos: { ...LIST, open: LIST.open.map((entry) => (entry.id === "t2" ? { ...entry, plan_minutes: 90 } : entry)) } }) };
  const { sent, user } = openQueue({}, replies);
  const panel = await panelOf();
  expect(within(panel).getByText("Work through your list")).toBeInTheDocument();
  expect(within(panel).getByText("4 to-dos on your notepad")).toBeInTheDocument();
  await user.click(within(panel).getByRole("button", { name: "Start focus queue" }));

  const rows = within(within(panel).getByRole("list", { name: "Your queue" })).getAllByRole("listitem");
  const names = rows.map((row) => row.querySelector(".queue-name")?.textContent).filter((name) => name != null);
  expect(names).toEqual(["Problem set 3", "CS 571 project demo", "Email TA about lab grade", "Lab report outline"]);
  expect(within(panel).getByText("0 of 4 set")).toBeInTheDocument();
  expect(within(panel).getByRole("button", { name: "Set 4 more times to start" })).toBeDisabled();
  expect(within(panel).getByRole("button", { name: "Break before CS 571 project demo: 5m break" })).toBeInTheDocument();

  const field = within(panel).getByRole("textbox", { name: "Time for Problem set 3, hours and minutes" });
  await user.type(field, "1:30");
  expect(within(panel).getByText("1 of 4 set")).toBeInTheDocument(); // counts before it's saved
  await user.tab();
  expect(sent.find((request) => request.method === "PATCH")?.body).toEqual({ plan_minutes: 90 });
  await waitFor(() => expect(field).toHaveValue("1:30"));
});

it("keeps setup open across a trip to the To-dos tab, with the to-do you added there in it", async () => {
  const { send, user } = openQueue({});
  let panel = await panelOf();
  await user.click(within(panel).getByRole("button", { name: "Start focus queue" }));
  expect(within(panel).getByText("How long for each?")).toBeInTheDocument();

  await user.click(within(panel).getByRole("button", { name: "To-dos", pressed: false }));
  expect(await screen.findByRole("complementary", { name: "Notepad" })).toBeInTheDocument();
  send({ todos: { ...LIST, open: [...LIST.open, item("t5", "Read chapter 7", "high")] } });
  await user.click(screen.getByRole("button", { name: "Focus queue", pressed: false }));

  panel = await panelOf();
  expect(within(panel).getByText("How long for each?")).toBeInTheDocument();
  expect(within(panel).queryByRole("button", { name: "Start focus queue" })).not.toBeInTheDocument();
  expect(within(panel).getByText("0 of 5 set")).toBeInTheDocument();
  expect(within(panel).getByRole("textbox", { name: "Time for Read chapter 7, hours and minutes" })).toBeInTheDocument();
});

it("picks a time from the list, sets a break, and starts at the top once every time is set", async () => {
  const started = { queue: running({}), todos: { ...TIMED, current: "t2" } };
  const withDemo = { ...TIMED, open: TIMED.open.map((entry) => (entry.id === "t4" ? { ...entry, plan_minutes: 60 } : entry)) };
  const routes = {
    "PATCH /api/todos/t4": answer({ todos: withDemo }),
    "POST /api/queue": answer(started),
  };
  const { sent, user } = openQueue({ todos: TIMED }, routes);
  const panel = await panelOf();
  await user.click(within(panel).getByRole("button", { name: "Start focus queue" }));
  expect(within(panel).getByText("4 of 4 set")).toBeInTheDocument();
  expect(within(panel).getByText("2h 20m with breaks")).toBeInTheDocument();
  expect(panel.querySelectorAll(".plan-ring-part")).toHaveLength(4);
  expect(within(panel).getByRole("button", { name: "Start focus queue" })).toHaveAttribute("data-ready");

  await user.click(within(panel).getByRole("button", { name: "Pick a time for CS 571 project demo" }));
  await user.click(await screen.findByRole("menuitemradio", { name: "1h" }));
  expect(sent.find((request) => request.method === "PATCH")?.body).toEqual({ plan_minutes: 60 });
  await user.click(within(panel).getByRole("button", { name: "Break before CS 571 project demo: 10m break" }));
  await user.click(await screen.findByRole("menuitemradio", { name: "No break" }));
  expect(sent.filter((request) => request.method === "PATCH").at(-1)?.body).toEqual({ break_minutes: 0 });

  await user.click(within(panel).getByRole("button", { name: "Start focus queue" }));
  expect(sent.find((request) => request.path === "/api/queue")?.body).toEqual({ action: "start", id: "t2" });
  expect(await within(panel).findByRole("timer", { name: "00:00 on Problem set 3" })).toBeInTheDocument();
});

it("moves a task anywhere in the queue while setting up, whatever its priority, and keeps that order as the queue's own", async () => {
  const keepOrder = (body: unknown) => answer({ queue: { ...OFF_QUEUE, order: (body as { order?: string[] }).order ?? [] }, todos: TIMED })(body);
  const { sent, user } = openQueue({ todos: TIMED }, { "POST /api/queue": keepOrder });
  const panel = await panelOf();
  expect(within(panel).getByText("One task at a time, starting in your notepad’s order.", { exact: false })).toBeInTheDocument();
  await user.click(within(panel).getByRole("button", { name: "Start focus queue" }));
  const names = () => [...panel.querySelectorAll(".queue-setup .queue-name")].map((name) => name.textContent);
  expect(names()).toEqual(["Problem set 3", "CS 571 project demo", "Email TA about lab grade", "Lab report outline"]);

  const grip = within(panel).getByRole("button", { name: "Move Lab report outline: drag, or use the up and down arrows" });
  grip.focus();
  await user.keyboard("{ArrowDown}"); // already last
  expect(sent.some((request) => request.path === "/api/queue")).toBe(false);
  await user.keyboard("{ArrowUp}");
  expect(sent.find((request) => request.path === "/api/queue")?.body).toEqual({ action: "order", order: ["t2", "t4", "t1", "t3"] });
  expect(names()).toEqual(["Problem set 3", "CS 571 project demo", "Lab report outline", "Email TA about lab grade"]); // at once
  expect(grip).toHaveFocus();
  await user.keyboard("{ArrowUp}{ArrowUp}");
  expect(sent.filter((request) => request.path === "/api/queue").at(-1)?.body).toEqual({ action: "order", order: ["t1", "t2", "t4", "t3"] });
  await waitFor(() => expect(names()).toEqual(["Lab report outline", "Problem set 3", "CS 571 project demo", "Email TA about lab grade"]));
  expect(within(panel).getByRole("button", { name: "Break before Problem set 3: 5m break" })).toBeInTheDocument(); // the breaks stay put
  await user.click(within(panel).getByRole("button", { name: "Start focus queue" }));
  expect(sent.filter((request) => request.path === "/api/queue").at(-1)?.body).toEqual({ action: "start", id: "t1" });
});

it("opens the rest of Up next, and moves any task left in it, whatever its priority", async () => {
  const quiz = item("t5", "Quiz review", "none", 20);
  const todos = { ...TIMED, current: "t2", open: [...TIMED.open, quiz] };
  const keepOrder = (body: unknown) => answer({ queue: running({ elapsed_s: 61, order: (body as { order: string[] }).order }), todos })(body);
  const { sent, user } = openQueue({ todos, queue: running({ elapsed_s: 60 }) }, { "POST /api/queue": keepOrder });
  const panel = await panelOf();
  const names = () => [...panel.querySelectorAll(".up-next-name")].map((name) => name.textContent);
  expect(names()).toEqual(["CS 571 project demo", "Email TA about lab grade", "Lab report outline"]);
  within(panel).getByRole("button", { name: /^Move Lab report outline/ }).focus();
  await user.keyboard("{ArrowUp}");
  expect(sent.find((request) => request.path === "/api/queue")?.body).toEqual({ action: "order", order: ["t4", "t1", "t3", "t5"] }); // the ones not shown follow

  await user.click(within(panel).getByRole("button", { name: "then 1 more" }));
  expect(names()).toEqual(["CS 571 project demo", "Lab report outline", "Email TA about lab grade", "Quiz review"]);
  const quizGrip = within(panel).getByRole("button", { name: /^Move Quiz review/ });
  quizGrip.focus();
  await user.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}");
  expect(sent.filter((request) => request.path === "/api/queue").at(-1)?.body).toEqual({ action: "order", order: ["t5", "t4", "t1", "t3"] });
  expect(names()[0]).toBe("Quiz review");
  expect(panel.querySelector(".up-next-row[data-next]")).toHaveTextContent("Quiz review");
  await user.click(within(panel).getByRole("button", { name: "Show fewer" }));
  expect(names()).toHaveLength(3);
});

it("copes with a Pi that doesn't send the queue's order yet (the page is pulled before the restart)", async () => {
  const { order: _missing, ...older } = running({ elapsed_s: 60 });
  openQueue({ todos: { ...TIMED, current: "t2" }, queue: older as FocusQueue });
  const panel = await panelOf();
  expect([...panel.querySelectorAll(".up-next-name")].map((name) => name.textContent)).toEqual(["CS 571 project demo", "Email TA about lab grade", "Lab report outline"]);
});

it("runs a task on the dial against its time, and Done closes the dial before the break", async () => {
  const finished = { id: "t2", text: "Problem set 3", priority: "high" as const, plan_minutes: 30, spent_s: 18 * 60 + 5 };
  const onBreak = { ...running({}), phase: "break" as const, task_id: null, elapsed_s: 0, finished: [finished] };
  const { sent, user } = openQueue(
    { todos: { ...TIMED, current: "t2" }, queue: running({ elapsed_s: 18 * 60 + 5 }) },
    { "POST /api/queue": answer({ queue: onBreak, todos: { ...TIMED, open: TIMED.open.filter((entry) => entry.id !== "t2") } }) },
  );
  const panel = await panelOf();
  expect(within(panel).getByText("Problem set 3")).toHaveClass("dial-title-text");
  expect(within(panel).getByRole("timer", { name: "18:05 on Problem set 3" })).toBeInTheDocument();
  expect(within(panel).getByRole("button", { name: "Planned time for Problem set 3: 30m" })).toHaveTextContent("of 30m");
  expect(readPips(panel, "0 of 4 done")).toEqual([4, 0]);
  expect(panel.querySelector(".dial")).not.toHaveAttribute("data-over");
  const upNext = within(within(panel).getByRole("list", { name: "Up next" })).getAllByRole("listitem");
  const names = upNext.map((row) => row.querySelector(".up-next-name")?.textContent).filter((name) => name != null);
  expect(names).toEqual(["CS 571 project demo", "Email TA about lab grade", "Lab report outline"]);
  expect(upNext.find((row) => row.hasAttribute("data-next"))).toHaveTextContent("CS 571 project demo");
  expect(within(panel).getByText("1h 50m after this")).toBeInTheDocument();

  await user.click(within(panel).getByRole("button", { name: "Done" }));
  expect(sent.find((request) => request.path === "/api/queue")?.body).toEqual({ action: "done", next: "t4" });
  expect(await within(panel).findByText("Done · 18:05 · break next")).toBeInTheDocument();
  expect(panel.querySelector(".dial-done")).toBeInTheDocument();
  expect(readPips(panel, "1 of 4 done")).toEqual([4, 0]); // its pip waits while the check flies up from the dial
  expect(panel.querySelector(".queue-flight")).toBeInTheDocument();
  expect(await within(panel).findByText("left of a 10m break", {}, { timeout: 3000 })).toBeInTheDocument();
  expect(readPips(panel, "1 of 4 done")).toEqual([4, 1]); // landed
  expect(panel.querySelector(".queue-flight")).toBeNull();
  expect(within(panel).getByRole("timer", { name: /^(10:00|09:5\d) left of your break$/ })).toBeInTheDocument();
  expect(within(panel).getByText("then 2 more · all done around", { exact: false })).toBeInTheDocument();
});

it("shows a pip per task in the queue, filled for the done ones, and follows the queue as it changes", async () => {
  const finished = { id: "t2", text: "Problem set 3", priority: "high" as const, plan_minutes: 30, spent_s: 1085 };
  const left = TIMED.open.filter((entry) => entry.id !== "t2");
  const queue = { ...running({ task_id: "t4" }), finished: [finished] }; // as the Pi keeps it, so this is a reload too
  const { send } = openQueue({ todos: { ...TIMED, open: left, current: "t4" }, queue });
  const panel = await panelOf();
  expect(readPips(panel, "1 of 4 done")).toEqual([4, 1]);
  expect(within(panel).getByRole("img", { name: "1 of 4 done" }).firstElementChild).toHaveAttribute("data-done"); // done ones first, in the queue's order
  send({ todos: { ...TIMED, open: [...left, item("t5", "Quiz review", "none", 20)], current: "t4" }, queue });
  await waitFor(() => expect(readPips(panel, "1 of 5 done")).toEqual([5, 1]));
  send({ todos: { ...TIMED, open: left.slice(1), current: "t4" }, queue });
  await waitFor(() => expect(readPips(panel, "1 of 3 done")).toEqual([3, 1]));
});

it("opens the whole queue to edit while it runs: delete a task, add one, and close it again", async () => {
  const without = TIMED.open.filter((entry) => entry.id !== "t1");
  const { sent, user } = openQueue(
    { todos: { ...TIMED, current: "t2" }, queue: running({ elapsed_s: 300 }) },
    {
      "DELETE /api/todos/t1": answer({ todos: { ...TIMED, current: "t2", open: without } }),
      "POST /api/todos": answer({ todos: { ...TIMED, current: "t2", open: [...without, item("t9", "Quiz review", "none")] } }),
    },
  );
  const panel = await panelOf();
  const readDeletes = () => within(panel).queryAllByRole("button", { name: /^Delete / }).map((button) => button.getAttribute("aria-label"));
  expect(readDeletes()).toEqual([]);
  await user.click(within(panel).getByRole("button", { name: "Edit queue" }));
  expect(within(panel).getByRole("timer", { name: /on Problem set 3$/ })).toBeInTheDocument(); // the dial keeps running above it
  expect(readDeletes()).toEqual(["Delete CS 571 project demo", "Delete Email TA about lab grade", "Delete Lab report outline"]);

  await user.click(within(panel).getByRole("button", { name: "Delete Lab report outline" }));
  await waitFor(() => expect(readPips(panel, "0 of 3 done")).toEqual([3, 0]));
  expect(sent.some((request) => request.method === "DELETE" && request.path === "/api/todos/t1")).toBe(true);
  await user.type(within(panel).getByRole("textbox", { name: "New to-do" }), "Quiz review{Enter}");
  await waitFor(() => expect(readPips(panel, "0 of 4 done")).toEqual([4, 0]));
  expect(readDeletes()).toContain("Delete Quiz review");

  await user.click(within(panel).getByRole("button", { name: "Done editing" }));
  await waitFor(() => expect(readDeletes()).toEqual([]));
  expect(within(panel).getByRole("button", { name: "Edit queue" })).toHaveAttribute("aria-pressed", "false");
});

it("edits the queue on a break too, with the break still counting down", async () => {
  const finished = { id: "t2", text: "Problem set 3", priority: "high" as const, plan_minutes: 30, spent_s: 1085 };
  const onBreak = { ...running({}), phase: "break" as const, task_id: null, elapsed_s: 10, finished: [finished] };
  const { user } = openQueue({ todos: { ...TIMED, open: TIMED.open.filter((entry) => entry.id !== "t2") }, queue: onBreak });
  const panel = await panelOf();
  expect(within(panel).queryByRole("list", { name: "Up next" })).toBeNull();
  await user.click(within(panel).getByRole("button", { name: "Edit queue" }));
  expect(within(within(panel).getByRole("list", { name: "Up next" })).getAllByRole("button", { name: /^Delete / })).toHaveLength(3);
  expect(within(panel).getByRole("timer", { name: /left of your break$/ })).toBeInTheDocument();
  expect(within(panel).getByRole("textbox", { name: "New to-do" })).toBeInTheDocument();
});

it("says the count in words when the queue is too long for pips", async () => {
  const many = Array.from({ length: 13 }, (_, index) => item(`m${index}`, `Task ${index}`, "none", 10));
  openQueue({ todos: { ...LIST, open: many, current: "m0" }, queue: running({ task_id: "m0" }) });
  const panel = await panelOf();
  expect(within(panel).getByText("0 of 13 done")).toBeInTheDocument();
  expect(panel.querySelector(".queue-pips")).toBeNull();
});

it("just fills the pip with reduced motion: no closing dial and no flight", async () => {
  const finished = { id: "t2", text: "Problem set 3", priority: "high" as const, plan_minutes: 30, spent_s: 1085 };
  const onBreak = { ...running({}), phase: "break" as const, task_id: null, elapsed_s: 0, finished: [finished] };
  const { user } = openQueue(
    { todos: { ...TIMED, current: "t2" }, queue: running({ elapsed_s: 1085 }) },
    { "POST /api/queue": answer({ queue: onBreak, todos: { ...TIMED, open: TIMED.open.filter((entry) => entry.id !== "t2") } }) },
    "always",
  );
  const panel = await panelOf();
  await user.click(within(panel).getByRole("button", { name: "Done" }));
  await waitFor(() => expect(readPips(panel, "1 of 4 done")).toEqual([4, 1]));
  expect(panel.querySelector(".dial-done, .queue-flight")).toBeNull();
});

it("steps out onto a warm lap past its time, and pushes All done around later", async () => {
  openQueue({ todos: { ...TIMED, current: "t2" }, queue: running({ elapsed_s: 40 * 60 + 18 }) });
  const panel = await panelOf();
  expect(panel.querySelector(".dial")).toHaveAttribute("data-over");
  expect(panel.querySelector(".dial-lap")).toBeInTheDocument();
  expect(panel.querySelector(".dial-ripple")).toBeNull(); // it was already over when the page opened
  expect(within(panel).getByRole("button", { name: "Planned time for Problem set 3: 30m" })).toHaveTextContent("+10:18 over");
  expect(panel.querySelector(".queue-end-chip")).toHaveAttribute("data-slip");
  expect(within(panel).getByText("+10m")).toBeInTheDocument();
});

it("ripples once when the plan runs out while you watch", async () => {
  const { send } = openQueue({ todos: { ...TIMED, current: "t2" }, queue: running({ elapsed_s: 30 * 60 - 1 }) });
  const panel = await panelOf();
  expect(panel.querySelector(".dial-ripple")).toBeNull();
  send({ todos: { ...TIMED, current: "t2" }, queue: running({ elapsed_s: 30 * 60 + 1 }) });
  await waitFor(() => expect(panel.querySelector(".dial-ripple")).toBeInTheDocument());
});

it("pauses at once and says so, then resumes", async () => {
  const { sent, user } = openQueue(
    { todos: { ...TIMED, current: "t2" }, queue: running({ elapsed_s: 300 }) },
    { "POST /api/queue": (body) => answer({ queue: running({ elapsed_s: 300, paused: (body as { action: string }).action === "pause" }), todos: TIMED })(body) },
  );
  const panel = await panelOf();
  await user.click(within(panel).getByRole("button", { name: "Pause" }));
  expect(within(panel).getByRole("button", { name: "Resume" })).toBeInTheDocument();
  expect(within(panel).getByRole("button", { name: "Planned time for Problem set 3: 30m" })).toHaveTextContent("Paused · of 30m");
  expect(panel.querySelector(".dial")).toHaveAttribute("data-paused");
  expect(sent.find((request) => request.path === "/api/queue")?.body).toEqual({ action: "pause" });
  await user.click(within(panel).getByRole("button", { name: "Resume" }));
  expect(sent.filter((request) => request.path === "/api/queue").at(-1)?.body).toEqual({ action: "resume" });
});

it("changes a later task's time and the break before it right where it's listed", async () => {
  const { sent, user } = openQueue(
    { todos: { ...TIMED, current: "t2" }, queue: running({ elapsed_s: 60 }) },
    { "PATCH /api/todos/t3": answer({ todos: TIMED }), "PATCH /api/todos/t4": answer({ todos: TIMED }) },
  );
  const panel = await panelOf();
  const upNext = within(panel).getByRole("list", { name: "Up next" });
  await user.click(within(upNext).getByRole("button", { name: "Planned time for Email TA about lab grade: 15m" }));
  await user.click(await screen.findByRole("menuitemradio", { name: "20m" }));
  expect(sent.find((request) => request.method === "PATCH")?.body).toEqual({ plan_minutes: 20 });
  await user.click(within(upNext).getByRole("button", { name: "Break before CS 571 project demo: 10m break" }));
  await user.click(await screen.findByRole("menuitemradio", { name: "No break" }));
  expect(sent.filter((request) => request.method === "PATCH").at(-1)?.body).toEqual({ break_minutes: 0 });
});

it("takes a to-do added mid-queue in its place, and leaves it out of the end time until it has one", async () => {
  const added = item("t5", "Quiz review", "high");
  const { send } = openQueue({ todos: { ...TIMED, current: "t2" }, queue: running({ elapsed_s: 60 }) });
  const panel = await panelOf();
  send({ todos: { ...TIMED, current: "t2", open: [...TIMED.open, added] }, queue: running({ elapsed_s: 61 }) });
  expect(await within(panel).findByText("1h 55m after this · 1 without a time")).toBeInTheDocument();
  expect(within(panel).getByText("then 1 more")).toBeInTheDocument();
  expect(within(panel).getByRole("button", { name: "Planned time for Quiz review: none" })).toHaveTextContent("Set time");
});

it("asks for the next one's time on the break when it has none, and only then starts it", async () => {
  const untimed = { ...TIMED, open: [item("t5", "Quiz review", "high", 0, 0), ...TIMED.open.slice(1)] };
  const { sent, user } = openQueue(
    { todos: untimed, queue: { ...running({}), phase: "break", task_id: null, elapsed_s: 4 } },
    { "PATCH /api/todos/t5": answer({ todos: { ...untimed, open: [{ ...untimed.open[0], plan_minutes: 25 }, ...untimed.open.slice(1)] } }), "POST /api/queue": answer({ queue: running({ task_id: "t5" }), todos: untimed }) },
  );
  const panel = await panelOf();
  expect(within(panel).getByText("How long will “Quiz review” take?")).toBeInTheDocument();
  expect(within(panel).getByRole("button", { name: "Start next" })).toBeDisabled();
  await user.type(within(panel).getByRole("textbox", { name: "Time for Quiz review, hours and minutes" }), "25");
  expect(within(panel).getByRole("button", { name: "Start next" })).toBeEnabled();
  await user.click(within(panel).getByRole("button", { name: "Start next" }));
  expect(sent.find((request) => request.method === "PATCH")?.body).toEqual({ plan_minutes: 25 });
  expect(sent.find((request) => request.path === "/api/queue")?.body).toEqual({ action: "start", id: "t5" });
});

it("sums the queue up at the end, and starts a new one or closes it", async () => {
  const done: FocusQueue = {
    ...OFF_QUEUE,
    phase: "done",
    started_at: 1_800_000_000,
    ended_at: 1_800_007_660,
    break_s: 900,
    finished: [
      { id: "t2", text: "Problem set 3", priority: "high", plan_minutes: 30, spent_s: 41 * 60 },
      { id: "t4", text: "CS 571 project demo", priority: "high", plan_minutes: 45, spent_s: 42 * 60 },
    ],
  };
  const { sent, user } = openQueue({ todos: TIMED, queue: done }, { "POST /api/queue": answer({ queue: OFF_QUEUE, todos: TIMED }) });
  const panel = await panelOf();
  expect(within(panel).getByText("All done")).toBeInTheDocument();
  expect(readPips(panel, "2 of 2 done")).toEqual([2, 2]);
  expect(within(panel).getByText("2 tasks, start to finish")).toBeInTheDocument();
  expect(within(panel).getByRole("timer", { name: "1:23:00" })).toBeInTheDocument();
  expect(panel.querySelectorAll(".dial-part")).toHaveLength(3); // Problem set 3 ran 11 minutes over, so it has an amber part
  expect(panel.querySelectorAll(".dial-part[data-over]")).toHaveLength(1);
  const stats = panel.querySelector(".queue-stats") as HTMLElement;
  expect(stats).toHaveTextContent("Planned1h 15mOver+8mBreaks15m");
  const report = within(within(panel).getByRole("list", { name: "Each task" })).getAllByRole("listitem");
  expect(report.map((row) => row.textContent)).toEqual(["Problem set 3+11m41m", "CS 571 project demo−3m42m"]);
  expect(report[0]).toHaveAttribute("data-over");

  await user.click(within(panel).getByRole("button", { name: "New queue" }));
  expect(sent.find((request) => request.path === "/api/queue")?.body).toEqual({ action: "close" });
  expect(await within(panel).findByText("4 of 4 set")).toBeInTheDocument(); // straight into setting up the next one
});

it("folds to a FocusQ button with the running task's ring, and the head's tabs switch between the two", async () => {
  const { user } = openQueue({ todos: { ...TIMED, current: "t2" }, queue: running({ elapsed_s: 18 * 60 + 5 }) });
  const panel = await panelOf();
  expect(within(panel).getByRole("button", { name: "Focus queue", pressed: true })).toBeInTheDocument();
  await user.click(within(panel).getByRole("button", { name: "To-dos", pressed: false }));
  expect(await screen.findByRole("complementary", { name: "Notepad" })).toBeInTheDocument();
  expect(window.localStorage.getItem("dayanpi.room-panel")).toBe("notepad");
  await user.click(screen.getByRole("button", { name: "Fold the notepad" }));
  const queueButton = screen.getByRole("button", { name: "Open the focus queue: 18:05 on Problem set 3" });
  expect(queueButton).toHaveTextContent("18m");
  await user.click(queueButton);
  expect(await panelOf()).not.toHaveClass("rail-collapsed");
  expect(window.localStorage.getItem("dayanpi.room-panel")).toBe("queue");
});

it("folds the focus queue once its dial has shrunk away, to a strip ring that opens it again", async () => {
  const { user } = openQueue({ todos: { ...TIMED, current: "t2" }, queue: running({ elapsed_s: 18 * 60 + 5 }) });
  const panel = await panelOf();
  await user.click(within(panel).getByRole("button", { name: "Fold the focus queue" }));
  expect(panel.querySelector(".dial")).toHaveAttribute("data-motion", "leave");
  const queueButton = await screen.findByRole("button", { name: "Open the focus queue: 18:05 on Problem set 3" });
  expect(queueButton.querySelector(".mini-ring")).toBeInTheDocument();
  await user.click(queueButton);
  expect((await panelOf()).querySelector(".dial")).toHaveAttribute("data-motion", "arrive");
});

it("opens as a sheet next to the notepad below 1280 px", async () => {
  window.localStorage.setItem("dayanpi.room-panel", "queue");
  serveApi({ "GET /api/me": answer({ user: OWNER }), "GET /api/focus": answer({ segments: [] }) });
  render(
    <MemoryRouter initialEntries={["/"]}>
      <App />
    </MemoryRouter>,
  );
  FakeEventSource.latest?.send({ ...makeSnapshot(makeFocus({ todos: TIMED })), room: { seats: [makeSeat()] } });
  const user = userEvent.setup();
  expect(screen.queryByRole("complementary", { name: "Focus queue" })).toBeNull();
  await user.click(await screen.findByRole("button", { name: "Focus queue" }));
  const sheet = await screen.findByRole("dialog", { name: "Focus queue" });
  expect(within(sheet).getByText("Work through your list")).toBeInTheDocument();
});
