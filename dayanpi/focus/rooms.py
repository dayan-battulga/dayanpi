"""The four rooms and who sits where (4 rooms of 6 seats; docs/focus-tracker.md "Rooms").

Each desk keeps its pick in room.json, {"room": 1-4 or null, "last": 1-4 or null}: the room it sits in, and the last
one it sat in, for the picker's "Last time". A seat needs being here too (sharing.is_here): someone who's gone keeps
their room but not their seat, and takes it again when they're back, unless six others filled the room meanwhile;
then their room is cleared and the picker shows them where they were. desks.seat_desks works out who holds a seat
once a second, first come first served by when each sat down.

The rooms' names are the owner's, in data/rooms.json (RoomNames), Library, Café, Studio and Late night until renamed.
"""

import unicodedata
from pathlib import Path

from dayanpi.utils.files import JsonSetting

ROOM_IDS = (1, 2, 3, 4)
ROOM_SEATS = 6
ROOM_FILE = "room.json"
ROOM_NAMES_FILE = "rooms.json"
DEFAULT_ROOM_NAMES = {"1": "Library", "2": "Café", "3": "Studio", "4": "Late night"}
ROOM_NAME_MAX = 32


def is_room(value: object) -> bool:
    # JSON's true is Python's 1, so the type is checked before the value.
    room = type(value) is int and value in ROOM_IDS
    return room


def check_room_name(value: str) -> str:
    """A room's name with the spaces around it gone: 1 to ROOM_NAME_MAX characters, no control characters."""
    name = value.strip()
    if not 1 <= len(name) <= ROOM_NAME_MAX or any(unicodedata.category(char) == "Cc" for char in name):
        raise ValueError(f"a room's name is 1 to {ROOM_NAME_MAX} characters, with no control characters")
    return name


def is_room_name(value: object) -> bool:
    try:
        named = isinstance(value, str) and check_room_name(value) == value
    except ValueError:
        named = False
    return named


class RoomSetting(JsonSetting):
    """read() is {"room", "last"}; sitting down sets both, leaving clears only "room"."""

    def __init__(self, path: Path) -> None:
        super().__init__(path, {"room": None, "last": None})

    def accepts(self, key: str, value: object) -> bool:
        return value is None or is_room(value)


class RoomNames(JsonSetting):
    """read() is each room's name by its id as text ("1" to "4"), the defaults until the owner renames one."""

    def __init__(self, path: Path) -> None:
        super().__init__(path, dict(DEFAULT_ROOM_NAMES))

    def accepts(self, key: str, value: object) -> bool:
        return is_room_name(value)
