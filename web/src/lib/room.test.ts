import { expect, it } from "vitest";
import { describeRooms, describeSeatLine, findDoneShare, listNames, listRoomSeats, listSharedPieces, summarizeRoom } from "@/lib/room";
import { ROOM_LIST, makeRoom, makeSeat } from "@/test/fixtures";

const SAM = makeSeat({ username: "sam", name: "Sam", state: "phone", focus_seconds: 6480 });
const ALEX = makeSeat({ username: "alex", name: "Alex", state: "away", focus_seconds: 7500 });
const ME = makeSeat({ focus_seconds: 11538 });

it("lists your room's seats, yours first and everyone else in it in the order they joined", () => {
  const kai = makeSeat({ username: "kai", name: "Kai", room: 2 });
  const usernames = (seats: ReturnType<typeof makeSeat>[]) => seats.map((seat) => seat.username);
  expect(usernames(listRoomSeats([SAM, ME, kai, ALEX], "dayan", 1))).toEqual(["dayan", "sam", "alex"]);
  // Just sat down in the Café: your seat comes along before the stream says so, and Kai is in it.
  expect(usernames(listRoomSeats([SAM, ME, kai, ALEX], "dayan", 2))).toEqual(["dayan", "kai"]);
  expect(listRoomSeats([SAM, ME, kai, ALEX], "dayan", null)).toEqual([]);
});

it("describes the four rooms: who's in each, today's focus, a full one and yours", () => {
  const six = ["a", "b", "c", "d", "e", "f"].map((username) => makeSeat({ username, name: username.toUpperCase(), room: 3, focus_seconds: 600 }));
  const away = makeSeat({ username: "zed", name: "Zed", here: false, state: "offline", room: null });
  const cards = describeRooms(makeRoom([ME, SAM, away, ...six], [ROOM_LIST[0], ROOM_LIST[1], { ...ROOM_LIST[2], talking: true }, ROOM_LIST[3]]), 1, 2);
  expect(cards.map((card) => [card.name, card.people.length, card.full, card.mine, card.last])).toEqual([
    ["Library", 2, false, true, false],
    ["Café", 0, false, false, true],
    ["Studio", 6, true, false, false],
    ["Late night", 0, false, false, false],
  ]);
  expect(cards[0].focusSeconds).toBe(11538 + 6480);
  expect(cards[2].talking).toBe(true);
  // Your own room is never full to you, even with six in it.
  expect(describeRooms(makeRoom(six), 3, 3)[2].full).toBe(false);
  expect(listNames([ME, SAM])).toBe("Dayan and Sam");
  expect(listNames([])).toBe("Nobody yet. Be the first.");
});

it("adds up today's focus of everyone here who shares it", () => {
  const room = summarizeRoom([ME, SAM, ALEX]);
  expect(room.focusSeconds).toBe(11538 + 6480 + 7500); // the mockup's 7h 05m
  expect(room.caption).toBe("3 of 6 here · focused together today");
  expect(room.hereLabel).toBe("Here now: Dayan, Sam, and Alex");

  const { focus_seconds: _hidden, ...privateSam } = SAM;
  const offline = { ...ALEX, here: false, state: "offline" as const, seconds_in_state: null };
  const fewer = summarizeRoom([ME, privateSam, offline]);
  expect(fewer.focusSeconds).toBe(11538); // Sam keeps it private and Alex isn't here
  expect(fewer.caption).toBe("2 of 6 here · focused together today");
  expect(summarizeRoom([ME]).caption).toBe("just you · focused today");
  expect(summarizeRoom([ME]).hereLabel).toBe("Here now: just you");
});

it("writes the line under a seat from what they share", () => {
  expect(describeSeatLine(makeSeat({ app: "Code" }))).toEqual({ todo: "finish the report", paused: false, app: "Code" });
  expect(describeSeatLine(makeSeat({ state: "phone", app: "Chrome", site: "github.com" }))).toEqual({ todo: "finish the report", paused: true, app: "Chrome, github.com" });
  expect(describeSeatLine(makeSeat({ todos: undefined }))).toEqual({ todo: null, paused: false, app: null });
  expect(describeSeatLine(makeSeat({ todos: { current: null, current_seconds: null, done: 0, total: 2 }, app: null }))).toEqual({ todo: null, paused: false, app: null });
});

it("fills the done bar with the share of to-dos done, and shows none without a list", () => {
  expect(findDoneShare(makeSeat())).toBe(25);
  expect(findDoneShare(makeSeat({ todos: { current: null, current_seconds: null, done: 0, total: 0 } }))).toBeNull();
  expect(findDoneShare(makeSeat({ todos: undefined }))).toBeNull();
});

it("lists the preview's pieces in Settings' order, only what the seat carries", () => {
  expect(listSharedPieces(makeSeat({ focus_seconds: 11538, app: "Code", site: "github.com" }))).toEqual([
    { key: "focus", text: "3h 12m today" },
    { key: "todos", text: "finish the report" },
    { key: "apps", text: "Code" },
    { key: "sites", text: "github.com" },
  ]);
  expect(listSharedPieces(makeSeat({ focus_seconds: undefined, todos: undefined }))).toEqual([]);
});
