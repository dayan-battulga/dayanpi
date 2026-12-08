from datetime import datetime

import pytest

from dayanpi.auth.accounts import check_username
from dayanpi.focus.desks import Desks, find_seated_room, seat_desks
from dayanpi.focus.rooms import ROOM_SEATS

NOW = datetime(2026, 11, 16, 19, 12).timestamp()


@pytest.mark.parametrize("name", ["", ".", "..", "a/b", "a\\b", "a\x00b", "removed"])
def test_a_desk_folder_is_one_plain_folder_under_users(tmp_path, name):
    with pytest.raises(ValueError):
        Desks(tmp_path).find_folder(name)


def test_nobody_can_join_as_removed():
    with pytest.raises(ValueError):
        check_username("Removed")


def test_each_name_has_one_desk_in_its_own_folder(tmp_path):
    desks = Desks(tmp_path)
    bo = desks.open("bo", NOW)
    assert desks.open("bo", NOW) is bo
    assert desks.open("cy", NOW) is not bo
    bo.todos.add("bo's", NOW)
    assert (tmp_path / "users" / "bo" / "todos.json").is_file()
    assert desks.open("cy", NOW).todos.snapshot(NOW)["open"] == []


def test_a_removed_desk_moves_aside_never_on_top_and_the_name_starts_empty(tmp_path):
    desks = Desks(tmp_path)
    desks.open("bo", NOW).todos.add("from the first bo", NOW)
    moved = desks.remove("bo", NOW)
    assert moved == tmp_path / "users" / "removed" / "bo-2026-11-16"
    assert "from the first bo" in (moved / "todos.json").read_text()
    assert not (tmp_path / "users" / "bo").exists()

    again = desks.open("bo", NOW)
    assert again.todos.snapshot(NOW)["open"] == [], "the same name starts empty"
    again.todos.add("from the second bo", NOW)
    assert desks.remove("bo", NOW) == tmp_path / "users" / "removed" / "bo-2026-11-16-2"
    assert "from the first bo" in (moved / "todos.json").read_text(), "the first one's folder is untouched"
    assert desks.remove("cy", NOW) is None, "a desk that never wrote anything has no folder to move"


def test_a_room_seats_six_here_first_come_first_served_and_a_seat_waits_while_youre_gone(tmp_path):
    desks = Desks(tmp_path)
    names = [f"p{index}" for index in range(ROOM_SEATS + 1)]
    people = {name: desks.open(name, 0.0) for name in names}
    for name, desk in people.items():
        desk.room.update({"room": 1, "last": 1})
    here = dict.fromkeys(names[:ROOM_SEATS], True) | {names[-1]: False}
    first = seat_desks(list(people.values()), here, 10.0)
    gone = seat_desks(list(people.values()), here | {"p0": False}, 11.0)
    kept = people["p0"].room.read()
    late = seat_desks(list(people.values()), here | {"p0": False, names[-1]: True}, 12.0)
    back = seat_desks(list(people.values()), here | {names[-1]: True}, 13.0)
    assert [first[name] for name in names] == [1] * ROOM_SEATS + [None], "someone who isn't here holds no seat"
    assert gone["p0"] is None and kept["room"] == 1, "gone keeps the room for later"
    assert late[names[-1]] == 1, "p0's seat was free while they were away"
    assert back["p0"] is None and people["p0"].room.read() == {"room": None, "last": 1}, "back to a full room: the picker asks again"
    assert find_seated_room(people["p1"]) == 1 and find_seated_room(people["p0"]) is None
