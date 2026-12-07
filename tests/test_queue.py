from datetime import datetime

import pytest

from dayanpi.focus.queue import FocusQueue, QueueRefused
from dayanpi.focus.todos import TodoList
from dayanpi.focus.tracker import FocusLog

NOON = datetime(2026, 11, 15, 12, 0).timestamp()
NEXT_DAY = datetime(2026, 11, 16, 9, 0).timestamp()


def make_queue(tmp_path) -> FocusQueue:
    queue = FocusQueue(tmp_path / "queue.json", TodoList(tmp_path / "todos.json", FocusLog(tmp_path / "focus_log")))
    return queue


def add_tasks(queue: FocusQueue, *plans: tuple[str, int, int]) -> list[str]:
    """(text, plan_minutes, break_minutes) each, through the queue's own to-do list."""
    todos = queue._todos
    ids = []
    for text, plan, rest in plans:
        item_id = todos.add(text, NOON)["id"]
        todos.change(item_id, NOON, plan_minutes=plan, break_minutes=rest)
        ids.append(item_id)
    return ids


def look(queue: FocusQueue, now: float) -> dict:
    snapshot = queue.snapshot(queue._todos.snapshot(now), now)
    return snapshot


def test_a_queue_runs_a_task_a_break_and_the_next_then_sums_up(tmp_path):
    queue = make_queue(tmp_path)
    first, second = add_tasks(queue, ("problem set", 30, 5), ("demo", 45, 10))
    assert look(queue, NOON)["phase"] == "off"
    queue.start(first, NOON)
    running = look(queue, NOON + 600)
    assert (running["phase"], running["task_id"], running["elapsed_s"], running["paused"]) == ("task", first, 600, False)
    assert queue._todos.snapshot(NOON + 600)["current"] == first, "the task on the stopwatch is the current to-do"
    queue.finish_task(second, NOON + 2100)  # 35 minutes, 5 over
    resting = look(queue, NOON + 2160)
    assert (resting["phase"], resting["task_id"], resting["elapsed_s"]) == ("break", None, 60)
    assert [entry["text"] for entry in queue._todos.snapshot(NOON + 2160)["done"]] == ["problem set"]
    queue.start(second, NOON + 2700)  # a 10 minute break
    queue.finish_task(None, NOON + 2700 + 2400)
    summary = look(queue, NOON + 6000)
    assert (summary["phase"], summary["elapsed_s"], summary["break_s"], summary["started_at"], summary["ended_at"]) == ("done", None, 600, NOON, NOON + 5100)
    assert [(entry["text"], entry["plan_minutes"], entry["spent_s"]) for entry in summary["finished"]] == [("problem set", 30, 2100), ("demo", 45, 2400)]
    queue.close(NOON + 6001)
    assert look(queue, NOON + 6002) == {
        "phase": "off", "task_id": None, "elapsed_s": None, "paused": False, "started_at": None, "ended_at": None, "break_s": 0, "finished": [],
        "order": [],
    }


def test_no_break_goes_straight_to_the_next_task(tmp_path):
    queue = make_queue(tmp_path)
    first, second = add_tasks(queue, ("one", 10, 5), ("two", 10, 0))
    queue.start(first, NOON)
    queue.finish_task(second, NOON + 300)
    running = look(queue, NOON + 360)
    assert (running["phase"], running["task_id"], running["elapsed_s"]) == ("task", second, 60)
    assert queue._todos.snapshot(NOON + 360)["current"] == second


def test_a_next_task_without_a_time_waits_on_a_break_even_with_no_break(tmp_path):
    queue = make_queue(tmp_path)
    first, second = add_tasks(queue, ("one", 10, 5), ("two", 0, 0))
    queue.start(first, NOON)
    queue.finish_task(second, NOON + 300)
    assert look(queue, NOON + 301)["phase"] == "break", "the page asks for its time before its stopwatch starts"


def test_pausing_leaves_the_paused_time_out(tmp_path):
    queue = make_queue(tmp_path)
    [task] = add_tasks(queue, ("one", 10, 5))
    queue.start(task, NOON)
    queue.pause(NOON + 100)
    assert look(queue, NOON + 400)["elapsed_s"] == 100
    assert look(queue, NOON + 400)["paused"]
    with pytest.raises(QueueRefused):
        queue.pause(NOON + 401)
    queue.resume(NOON + 500)
    assert look(queue, NOON + 520)["elapsed_s"] == 120
    queue.finish_task(None, NOON + 560)
    assert look(queue, NOON + 600)["finished"][0]["spent_s"] == 160


def test_a_task_checked_off_somewhere_else_ends_its_stopwatch_there(tmp_path):
    queue = make_queue(tmp_path)
    first, second = add_tasks(queue, ("one", 10, 5), ("two", 10, 5))
    queue.start(first, NOON)
    queue._todos.change(first, NOON + 300, done=True)  # the Desk's checkbox
    resting = look(queue, NOON + 420)
    assert (resting["phase"], resting["elapsed_s"]) == ("break", 120), "the break started when it was checked off"
    assert resting["finished"][0]["spent_s"] == 300
    queue.start(second, NOON + 600)
    queue._todos.delete(second, NOON + 700)  # deleted isn't done, so it isn't in the summary
    resting = look(queue, NOON + 700)
    assert (resting["phase"], [entry["text"] for entry in resting["finished"]]) == ("break", ["one"])


def test_starting_needs_an_open_to_do_and_finishing_needs_a_task(tmp_path):
    queue = make_queue(tmp_path)
    first, second = add_tasks(queue, ("one", 10, 5), ("two", 10, 5))
    queue._todos.change(second, NOON, done=True)
    for refused in (lambda: queue.start("gone", NOON), lambda: queue.start(second, NOON), lambda: queue.finish_task(None, NOON), lambda: queue.close(NOON)):
        with pytest.raises(QueueRefused):
            refused()
    queue.start(first, NOON)
    queue.start(first, NOON + 60)
    assert look(queue, NOON + 120)["elapsed_s"] == 120, "starting the same one again keeps its stopwatch"


def test_ending_early_keeps_what_got_done_and_leaves_the_task_open(tmp_path):
    queue = make_queue(tmp_path)
    first, second = add_tasks(queue, ("one", 10, 5), ("two", 10, 5))
    queue.start(first, NOON)
    queue.end(NOON + 60)
    assert look(queue, NOON + 60)["phase"] == "off", "nothing done: no summary"
    queue.start(first, NOON + 100)
    queue.finish_task(second, NOON + 400)
    queue.start(second, NOON + 700)
    queue.end(NOON + 800)
    ended = look(queue, NOON + 800)
    assert (ended["phase"], ended["break_s"], [entry["text"] for entry in ended["finished"]]) == ("done", 300, ["one"])
    assert [item["text"] for item in queue._todos.snapshot(NOON + 800)["open"]] == ["two"]


def test_a_dragged_order_keeps_open_to_dos_once_and_lasts_until_the_summary_is_put_away(tmp_path):
    queue = make_queue(tmp_path)
    first, second, third = add_tasks(queue, ("one", 10, 0), ("two", 10, 5), ("three", 10, 5))
    queue._todos.change(second, NOON, done=True)
    queue.set_order([third, "gone", second, third, first], NOON)
    assert look(queue, NOON)["order"] == [third, first], "only open to-dos, each once"
    assert look(make_queue(tmp_path), NOON)["order"] == [third, first], "kept in queue.json"
    queue.start(third, NOON)
    assert look(queue, NOON)["order"] == [third, first], "the order set while setting up carries on into the queue"
    queue.end(NOON + 60)
    assert look(queue, NOON + 60)["order"] == [third, first], "ending with nothing done goes back to setting up in it"
    queue.start(third, NOON + 100)
    queue.finish_task(None, NOON + 200)
    assert look(queue, NOON + 200)["order"] == [third, first], "the summary still has it"
    queue.close(NOON + 300)
    assert look(queue, NOON + 300)["order"] == [], "put away: the next queue starts in the notepad's order"
    queue.set_order([first], NOON + 400)
    queue.set_order([], NOON + 401)
    assert look(queue, NOON + 401)["order"] == [], "an empty order is the notepad's again"


def test_a_queue_survives_a_restart_and_a_summary_goes_away_the_next_day(tmp_path):
    queue = make_queue(tmp_path)
    [task] = add_tasks(queue, ("one", 10, 5))
    queue.start(task, NOON)
    again = make_queue(tmp_path)
    assert (look(again, NOON + 90)["phase"], look(again, NOON + 90)["elapsed_s"]) == ("task", 90)
    again.finish_task(None, NOON + 120)
    assert look(make_queue(tmp_path), NOON + 200)["phase"] == "done"
    assert look(make_queue(tmp_path), NEXT_DAY)["phase"] == "off"


def test_an_unreadable_queue_file_starts_off(tmp_path):
    (tmp_path / "queue.json").write_text("{not json")
    assert look(make_queue(tmp_path), NOON)["phase"] == "off"
    (tmp_path / "queue.json").write_text('{"phase": "sideways"}')
    assert look(make_queue(tmp_path), NOON)["phase"] == "off"
