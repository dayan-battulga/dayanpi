import { useHeldReply } from "@/hooks/useHeldReply";
import { OFF_QUEUE } from "@/lib/focusQueue";
import { request } from "@/lib/http";
import { applyTodoChange, removeTodo, sendTodo, type TodoChange } from "@/lib/todos";
import type { FocusQueue, FocusStatus, Todos } from "@/lib/types";

const NO_TODOS: Todos = { current: null, open: [], done: [] };

export type QueueAction =
  | { action: "start"; id: string }
  | { action: "done"; next: string | null }
  | { action: "order"; order: string[] } // the queue's tasks in the order you dragged them into
  | { action: "pause" | "resume" | "end" | "close" };

interface QueueView {
  queue: FocusQueue;
  queueAt: number; // this page's clock when queue.elapsed_s was right
  todos: Todos;
}

export interface QueueControl {
  queue: FocusQueue;
  todos: Todos;
  elapsed: number; // the stopwatch now, in seconds
  act: (action: QueueAction) => Promise<void>;
  setTimes: (id: string, change: Pick<TodoChange, "plan_minutes" | "break_minutes">) => void;
  addTodo: (text: string) => Promise<string | null>; // the new to-do's id, null when the Pi didn't take it
  deleteTodo: (id: string) => void;
}

// The focus queue and the to-dos it runs over, held together (hooks/useHeldReply), so a Done shows the next task and the
// list without it in one go. The stopwatch ticks on from whenever its last number came in.
export function useFocusQueue(focus: FocusStatus | undefined, now: number, receivedAt: number): QueueControl {
  // OFF_QUEUE under it fills in what a Pi that's older than the page doesn't send yet (order, between a pull and the restart).
  const streamed = { queue: { ...OFF_QUEUE, ...focus?.queue }, queueAt: receivedAt, todos: focus?.todos ?? NO_TODOS };
  const { shown, send } = useHeldReply<QueueView>(streamed, now);
  const { queue, queueAt, todos } = shown;
  const counting = queue.elapsed_s != null && !queue.paused;
  const elapsed = (queue.elapsed_s ?? 0) + (counting ? Math.max(0, now - queueAt) : 0);

  const act = async (action: QueueAction) => {
    // Pausing and a new order show at once; anything that moves the queue on waits for the Pi, which knows what's next.
    const pausing = action.action === "pause" || action.action === "resume";
    let guess: QueueView | null = pausing ? { queue: { ...queue, paused: action.action === "pause", elapsed_s: elapsed }, queueAt: now, todos } : null;
    if (action.action === "order") {
      guess = { queue: { ...queue, order: action.order }, queueAt, todos };
    }
    const ask = async () => {
      const body = (await request<QueueView>("POST", "/api/queue", action)).body;
      return body == null ? null : { queue: { ...OFF_QUEUE, ...body.queue }, queueAt: Date.now() / 1000, todos: body.todos };
    };
    await send(guess, ask, "Couldn't do that. Try again in a moment.");
  };
  // A change to the to-dos themselves (a time, a new one, one deleted): the queue stays where it is.
  const changeTodos = (guess: Todos | null, method: "POST" | "PATCH" | "DELETE", path: string, body: object | undefined, failure: string) => {
    const ask = async () => {
      const replied = await sendTodo(method, path, body);
      return replied == null ? null : { queue, queueAt, todos: replied };
    };
    return send(guess == null ? null : { queue, queueAt, todos: guess }, ask, failure);
  };
  const setTimes = (id: string, change: Pick<TodoChange, "plan_minutes" | "break_minutes">) => {
    void changeTodos(applyTodoChange(todos, id, change, now), "PATCH", `/api/todos/${id}`, change, "Couldn't save that time");
  };
  // A new row only shows once the Pi has given it an id, like the notepad's.
  const addTodo = async (text: string) => {
    const before = new Set(todos.open.map((item) => item.id));
    const replied = await changeTodos(null, "POST", "/api/todos", { text }, "Couldn't add that to-do");
    const added = replied?.todos.open.find((item) => !before.has(item.id))?.id ?? null;
    return added;
  };
  const deleteTodo = (id: string) => {
    void changeTodos(removeTodo(todos, id), "DELETE", `/api/todos/${id}`, undefined, "Couldn't delete that to-do");
  };
  return { queue, todos, elapsed, act, setTimes, addTodo, deleteTodo };
}
