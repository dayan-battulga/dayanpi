"""The focus queue: your open to-dos one at a time, each with a stopwatch against the time you planned for it.

What's left is your open to-dos (the page works that out), and each to-do carries its planned time and the break
before it (focus/todos.py's plan_minutes and break_minutes), so adding, checking off or re-timing a to-do changes the
queue at once. The queue runs them in the notepad's order (high to none) until you drag one somewhere else in the
queue: then it keeps that order of to-do ids as its own, whatever their priorities, and the page fits a to-do that
isn't in it in after the one before it on the notepad. That order lasts until the summary is put away. The rest kept
here is where the queue is: the task or break that's running, since when, how long it's been paused, and what it
finished, for the summary. It's all timestamps, so nothing ticks here and a restart picks up where it was. Saved whole
in the desk's queue.json.
"""

import json
import logging
import threading
from dataclasses import asdict, dataclass, field
from pathlib import Path

from dayanpi.focus.todos import TODOS_MAX, TodoList
from dayanpi.focus.tracker import format_day
from dayanpi.utils.files import write_atomically

QUEUE_FILE = "queue.json"
PHASES = ("off", "task", "break", "done")

logger = logging.getLogger(__name__)


class QueueRefused(Exception):
    """The action doesn't fit where the queue is, or its to-do isn't open."""


@dataclass
class QueueState:
    phase: str = "off"  # one of PHASES
    task_id: str | None = None  # the to-do on the stopwatch, while phase is "task"
    phase_started_at: float | None = None
    paused_at: float | None = None
    paused_s: float = 0.0  # paused so far in this task or break
    started_at: float | None = None
    ended_at: float | None = None
    break_s: float = 0.0  # breaks taken, the one running not counted yet
    finished: list[dict] = field(default_factory=list)  # {id, text, priority, plan_minutes, spent_s} per task done
    order: list[str] = field(default_factory=list)  # to-do ids in the order you dragged them into; empty = the notepad's


def count_elapsed(state: QueueState, now: float) -> float:
    """Seconds into the running task or break, pauses left out."""
    started = state.phase_started_at if state.phase_started_at is not None else now
    elapsed = max(0.0, (state.paused_at if state.paused_at is not None else now) - started - state.paused_s)
    return elapsed


class FocusQueue:
    """Thread-safe: requests and the stream's snapshots both land here. Calls into the to-do list, never the other way."""

    def __init__(self, path: Path, todos: TodoList) -> None:
        self._path = path
        self._todos = todos
        self._lock = threading.Lock()
        self._state = self._load()

    def start(self, item_id: str, now: float) -> None:
        """Puts an open to-do on the stopwatch: the queue's first, the one after a break, or a new queue after the last."""
        with self._lock:
            if self._find_open(item_id, now) is None:
                raise QueueRefused
            state = self._state
            if state.phase in ("off", "done"):  # an order dragged in while setting up carries on; a summary's doesn't
                self._state = state = QueueState(started_at=now, order=state.order if state.phase == "off" else [])
            elif state.phase == "break":
                state.break_s += count_elapsed(state, now)
            if state.phase != "task" or state.task_id != item_id:  # the same one again keeps its stopwatch
                self._begin_locked("task", item_id, now)
            self._todos.change(item_id, now, current=True)
            self._save_locked()

    def finish_task(self, next_id: str | None, now: float) -> None:
        """Done: checks the to-do off and goes on to the break before next_id, straight to it when that break is
        "no break" and it has a time (one without waits on a break of none for the page to ask), or to the summary when
        nothing's next."""
        with self._lock:
            state = self._state
            item = self._find_open(state.task_id, now) if state.phase == "task" else None
            if item is None:
                raise QueueRefused
            self._record_locked(item, count_elapsed(state, now))
            self._todos.change(item["id"], now, done=True)
            following = None if next_id is None else self._find_open(next_id, now)
            if next_id is None:
                self._end_locked(now)
            elif following is not None and following["break_minutes"] == 0 and following["plan_minutes"] > 0:
                self._begin_locked("task", following["id"], now)
                self._todos.change(following["id"], now, current=True)
            else:
                self._begin_locked("break", None, now)
            self._save_locked()

    def pause(self, now: float) -> None:
        with self._lock:
            state = self._state
            if state.phase not in ("task", "break") or state.paused_at is not None:
                raise QueueRefused
            state.paused_at = now
            self._save_locked()

    def resume(self, now: float) -> None:
        with self._lock:
            state = self._state
            if state.paused_at is None:
                raise QueueRefused
            state.paused_s += now - state.paused_at
            state.paused_at = None
            self._save_locked()

    def end(self, now: float) -> None:
        """Ends the queue where it is: the summary when anything got done, off otherwise. A task on the stopwatch stays
        open (and current), since it isn't done."""
        with self._lock:
            if self._state.phase not in ("task", "break"):
                raise QueueRefused
            self._end_locked(now)
            self._save_locked()

    def set_order(self, ids: list[str], now: float) -> None:
        """The order you dragged the queue's to-dos into, whatever their priorities. Only open to-dos are kept, each
        once; an empty list goes back to the notepad's order."""
        with self._lock:
            open_ids = {item["id"] for item in self._todos.snapshot(now)["open"]}
            self._state.order = [item_id for item_id in dict.fromkeys(ids) if item_id in open_ids][:TODOS_MAX]
            self._save_locked()

    def close(self, now: float) -> None:
        """Puts the summary away."""
        with self._lock:
            if self._state.phase != "done":
                raise QueueRefused
            self._state = QueueState()
            self._save_locked()

    def snapshot(self, todos: dict, now: float) -> dict:
        """Where the queue is, for the page. todos is the list's own snapshot: a task checked off or deleted somewhere
        else (the Desk, the notepad) ends its stopwatch here, and the next day puts a summary away."""
        with self._lock:
            state = self._state
            if state.phase == "task" and all(item["id"] != state.task_id for item in todos["open"]):
                done = next((item for item in todos["done"] if item["id"] == state.task_id), None)
                ended_at = now if done is None else max(state.phase_started_at or now, min(now, done["done_at"]))
                if done is not None:
                    self._record_locked(done, count_elapsed(state, ended_at))
                self._begin_locked("break", None, ended_at)
                self._save_locked()
            elif state.phase == "done" and state.ended_at is not None and format_day(state.ended_at) != format_day(now):
                self._state = state = QueueState()
                self._save_locked()
            running = state.phase in ("task", "break")
            described = {
                "phase": state.phase,
                "task_id": state.task_id,
                "elapsed_s": round(count_elapsed(state, now), 1) if running else None,
                "paused": state.paused_at is not None,
                "started_at": state.started_at,
                "ended_at": state.ended_at,
                "break_s": round(state.break_s),
                "finished": [dict(entry) for entry in state.finished],
                "order": list(state.order),
            }
        return described

    # ----- inside the lock -----

    def _find_open(self, item_id: str | None, now: float) -> dict | None:
        found = next((item for item in self._todos.snapshot(now)["open"] if item["id"] == item_id), None)
        return found

    def _begin_locked(self, phase: str, task_id: str | None, now: float) -> None:
        state = self._state
        state.phase, state.task_id, state.phase_started_at, state.paused_at, state.paused_s = phase, task_id, now, None, 0.0

    def _record_locked(self, item: dict, spent_s: float) -> None:
        entry = {"id": item["id"], "text": item["text"], "priority": item["priority"], "plan_minutes": item["plan_minutes"], "spent_s": round(spent_s)}
        self._state.finished.append(entry)

    def _end_locked(self, now: float) -> None:
        state = self._state
        if state.phase == "break":
            state.break_s += count_elapsed(state, now)
        if state.finished:
            self._begin_locked("done", None, now)
            state.ended_at = now
        else:  # nothing got done: back to setting up, in the order you'd dragged it into
            self._state = QueueState(order=state.order)

    def _save_locked(self) -> None:
        try:
            write_atomically(self._path, json.dumps(asdict(self._state)))
        except OSError:
            logger.exception("focus queue save failed: %s", self._path)

    def _load(self) -> QueueState:
        state = QueueState()
        try:
            saved = QueueState(**json.loads(self._path.read_text(encoding="utf-8")))
            state = saved if saved.phase in PHASES else state
        except FileNotFoundError:
            pass
        except (ValueError, TypeError):
            logger.warning("focus queue unreadable, starting with none: %s", self._path)
        return state
