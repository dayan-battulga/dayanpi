import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "@/App";
import type { FocusStatus, Seat, User } from "@/lib/types";
import { answer, serveApi, type Route } from "@/test/fakeApi";
import { FakeEventSource } from "@/test/fakeStream";
import { MEMBER, OWNER, ROOM_LIST, makeFocus, makeRoom, makeSeat, makeSnapshot } from "@/test/fixtures";

vi.mock("@/lib/navigation", () => ({ loadPage: vi.fn() }));

const ME = makeSeat({ focus_seconds: 11538, app: "Code" });
const SAM = makeSeat({ username: "sam", name: "Sam", state: "phone", seconds_in_state: 365, focus_seconds: 6480, todos: { current: "Read chapter 7", current_seconds: 1440, done: 1, total: 4 }, app: "Chrome" });
// Alex shares nothing but the status, which always shows: no focus time, no to-dos, no apps.
const ALEX: Seat = { username: "alex", name: "Alex", here: true, state: "away", seconds_in_state: 760, shares: [], room: 1, lamp: "teal" };
// In the Café, so never in the Library's seats.
const KAI = makeSeat({ username: "kai", name: "Kai", room: 2, focus_seconds: 1800 });

function ShowPath() {
  return <output aria-label="Path">{useLocation().pathname}</output>;
}

function openRoom(me: User, seats: Seat[], path = "/", focus: Partial<FocusStatus> = {}, routes: Record<string, Route> = {}) {
  const sent = serveApi({ "GET /api/me": answer({ user: me }), "GET /api/tokens": answer({ tokens: [] }), "GET /api/invites": answer({ invites: [] }), "GET /api/accounts": answer({ accounts: [] }), ...routes });
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <ShowPath />
    </MemoryRouter>,
  );
  FakeEventSource.latest?.send({ ...makeSnapshot(makeFocus(focus)), room: makeRoom(seats) });
  const user = userEvent.setup();
  return { user, sent };
}

const seatNames = () => within(screen.getByRole("region", { name: "Seats" })).getAllByRole("article").map((seat) => seat.getAttribute("aria-label"));

beforeEach(() => {
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("is what / shows, with the Room tab current", async () => {
  openRoom(OWNER, [ME, SAM, ALEX]);
  expect(await screen.findByRole("region", { name: "Seats" })).toBeInTheDocument();
  expect(screen.getByRole("status", { name: "Path" })).toHaveTextContent(/^\/$/);
  const tabs = within(screen.getByRole("navigation", { name: "Pages" }));
  expect(await tabs.findByRole("link", { name: "Pi" })).toBeInTheDocument();
  expect(tabs.getAllByRole("link").map((link) => link.textContent)).toEqual(["Room", "Desk", "Pi"]);
  expect(tabs.getByRole("link", { name: "Room" })).toHaveAttribute("aria-current", "page");
});

it("sends an unknown address to the room", async () => {
  openRoom(OWNER, [ME], "/nowhere");
  await waitFor(() => expect(screen.getByRole("status", { name: "Path" })).toHaveTextContent(/^\/$/));
});

it("adds up the focus of everyone in your room who shares it, and says who's here", async () => {
  openRoom(OWNER, [SAM, ALEX, KAI, ME]);
  expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("5h 00m"); // Alex keeps theirs private, Kai's in the Café
  expect(screen.getByText("3 of 6 here · focused together today")).toBeInTheDocument();
  expect(screen.getByText("Here now: Dayan, Sam and Alex")).toBeInTheDocument();
  expect(Array.from(document.querySelectorAll(".here-face"), (face) => [face.textContent, face.getAttribute("data-state")])).toEqual([
    ["D", "working"],
    ["S", "phone"],
    ["A", "away"],
  ]);
});

it("hints to keep your camera on after the caption while your desk tracks with this browser's camera", async () => {
  openRoom(MEMBER, [makeSeat({ username: "sam", name: "Sam" })], "/", { camera_source: "browser" });
  const caption = await screen.findByText(/^just you · focused today/);
  expect(caption).toHaveTextContent(/^just you · focused today · keep your camera on to count your focus$/);
  expect(within(caption).getByText("· keep your camera on to count your focus")).toHaveClass("room-hint"); // its own, quieter span
});

it("puts the hint after the together caption", async () => {
  openRoom(OWNER, [SAM, ALEX, ME], "/", { camera_source: "browser" });
  expect(await screen.findByText(/^3 of 6 here/)).toHaveTextContent(/^3 of 6 here · focused together today · keep your camera on to count your focus$/);
});

it("leaves the hint out while the Pi's cameras track your desk", async () => {
  openRoom(OWNER, [ME], "/", { camera_source: "pi", picture_source: "browser" });
  expect(await screen.findByText("just you · focused today")).toBeInTheDocument();
  expect(document.querySelector(".room-hint")).toBeNull();
});

it("draws each seat with only what that person shares, yours first and called You", async () => {
  openRoom(OWNER, [SAM, ALEX, KAI, ME]);
  await screen.findByRole("region", { name: "Seats" });
  expect(seatNames()).toEqual(["Dayan, you", "Sam, on the phone", "Alex, away"]);

  const mine = within(screen.getByRole("article", { name: "Dayan, you" }));
  expect(mine.getByText("You")).toBeInTheDocument();
  expect(mine.getByText("3h 12m")).toHaveClass("seat-chip");
  expect(mine.getByText("finish the report")).toBeInTheDocument();
  expect(mine.getByText("· Code")).toHaveClass("seat-app");
  expect(mine.getByText("1 of 4 to-dos done")).toBeInTheDocument();

  const sam = within(screen.getByRole("article", { name: "Sam, on the phone" }));
  expect(sam.getByText("06:05")).toHaveClass("seat-timer");
  // On the phone, so the to-do isn't counting: "· paused" goes with the app, in its dim color, like SeatsInfo's.
  expect(sam.getByText("Read chapter 7").closest(".seat-line")).toHaveTextContent(/^Read chapter 7 · paused · Chrome$/);
  expect(sam.getByText("· paused")).toHaveClass("seat-paused");

  const alex = screen.getByRole("article", { name: "Alex, away" });
  expect(alex.querySelector(".seat-chip, .seat-bar")).toBeNull();
  // No to-do or app to show, so the line says where they are instead (RoomV2's Jordan).
  expect(alex.querySelector(".seat-line")).toHaveTextContent(/^Away$/);
  expect(within(alex).getByText("A")).toHaveClass("seat-initial");
  expect(alex).toHaveAttribute("data-state", "away");
});

it("leaves out anyone who isn't sitting in your room", async () => {
  openRoom(OWNER, [ME, { ...ALEX, here: false, state: "offline", seconds_in_state: null, room: null }, KAI]);
  expect(await screen.findByRole("article", { name: "Dayan, you" })).toBeInTheDocument();
  expect(seatNames()).toEqual(["Dayan, you"]);
});

// Room.dc.html: your seat alone, and a quiet line under it. Inviting someone is in Settings.
it("says it's just you when nobody else is sitting in your room", async () => {
  openRoom(OWNER, [ME, KAI]);
  const seats = await screen.findByRole("region", { name: "Seats" });
  expect(seatNames()).toEqual(["Dayan, you"]);
  expect(within(seats).getByText("Just you for now. Others show up here when they sit down.")).toHaveClass("room-alone");
  expect(within(seats).queryByRole("link")).toBeNull();
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("3h 12m");
  expect(screen.getByText("just you · focused today")).toBeInTheDocument();
});

it("drops the alone line once someone else sits down", async () => {
  openRoom(MEMBER, [makeSeat({ username: "sam", name: "Sam" }), makeSeat({ username: "lee", name: "Lee" })]);
  expect(await screen.findByRole("article", { name: "Sam, you" })).toBeInTheDocument();
  expect(screen.queryByText(/Just you for now/)).toBeNull();
});

// ----- the four rooms -----

const SIX_IN_STUDIO = ["a", "b", "c", "d", "e", "f"].map((username) => makeSeat({ username, name: username.toUpperCase(), room: 3 }));
const roomCards = () => within(screen.getByRole("region", { name: "Rooms" })).getAllByLabelText(/ of 6 here/).map((card) => card.getAttribute("aria-label"));

it("shows the picker while you're in no room, and Take a seat sits you down at once", async () => {
  const sitDown = answer({ room: 2, last_room: 2 });
  const { user, sent } = openRoom(OWNER, [{ ...ME, room: null }, SAM, KAI, ...SIX_IN_STUDIO], "/", { room: null, last_room: 2 }, { "POST /api/room/sit": sitDown });
  expect(await screen.findByRole("heading", { level: 1, name: "Pick a room" })).toBeInTheDocument();
  expect(roomCards()).toEqual(["Library, 1 of 6 here", "Café, 1 of 6 here", "Studio, 6 of 6 here, full", "Late night, 0 of 6 here"]);
  expect(screen.queryByRole("region", { name: "Seats" })).toBeNull();
  const cafe = screen.getByRole("button", { name: "Café, 1 of 6 here" });
  expect(within(cafe).getByText("Last time")).toBeInTheDocument();
  // The line that slides in on hover: who's there, today's total and the way in.
  expect(within(cafe).getByText("Kai")).toBeInTheDocument();
  expect(within(cafe).getByText("30m today")).toBeInTheDocument();
  expect(within(cafe).getByText("Take a seat")).toBeInTheDocument();
  // A full room is no button at all, and has no way in.
  expect(screen.queryByRole("button", { name: /^Studio/ })).toBeNull();
  const studio = screen.getByRole("group", { name: "Studio, 6 of 6 here, full" });
  expect(studio).toHaveAttribute("aria-disabled", "true");
  expect(within(studio).getByText("Full")).toBeInTheDocument();
  expect(within(studio).queryByText("Take a seat")).toBeNull();
  expect(within(screen.getByRole("button", { name: "Late night, 0 of 6 here" })).getByText("Nobody yet. Be the first.")).toBeInTheDocument();

  await user.click(cafe);
  expect(sent.at(-1)).toMatchObject({ method: "POST", path: "/api/room/sit", body: { room: 2 } });
  expect(await screen.findByRole("region", { name: "Seats" })).toBeInTheDocument();
  expect(seatNames()).toEqual(["Dayan, you", "Kai, focused"]);
  expect(screen.getByRole("button", { name: "Room: Café. Switch rooms" })).toBeInTheDocument();
});

it("keeps you in the picker and says so when the room filled up first", async () => {
  const { user } = openRoom(OWNER, [{ ...ME, room: null }], "/", { room: null }, { "POST /api/room/sit": answer({ detail: "that room is full" }, 409) });
  await user.click(await screen.findByRole("button", { name: "Café, 0 of 6 here" }));
  expect(await screen.findByText("That room just filled up. Pick another one.")).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1, name: "Pick a room" })).toBeInTheDocument();
});

it("switches rooms from the room's name, with a full one turned off, and Leave brings the picker back", async () => {
  const routes = { "POST /api/room/sit": answer({ room: 4, last_room: 4 }), "POST /api/room/leave": answer({ room: null, last_room: 4 }) };
  const { user, sent } = openRoom(OWNER, [ME, SAM, KAI, ...SIX_IN_STUDIO], "/", {}, routes);
  await user.click(await screen.findByRole("button", { name: "Room: Library. Switch rooms" }));
  const menu = await screen.findByRole("menu");
  const items = within(menu).getAllByRole("menuitemradio");
  expect(items.map((item) => item.textContent)).toEqual(["LibraryYou’re here · 2 of 6", "Café1 of 6", "StudioFull", "Late nightEmpty"]);
  expect(items[0]).toHaveAttribute("aria-checked", "true");
  expect(items[2]).toHaveAttribute("data-disabled");
  expect(within(menu).getByRole("menuitem", { name: "All rooms" })).toHaveAttribute("href", "/rooms");

  await user.click(items[3]);
  expect(sent.at(-1)).toMatchObject({ method: "POST", path: "/api/room/sit", body: { room: 4 } });
  expect(await screen.findByRole("button", { name: "Room: Late night. Switch rooms" })).toBeInTheDocument();
  expect(seatNames()).toEqual(["Dayan, you"]);

  await user.click(screen.getByRole("button", { name: "Room: Late night. Switch rooms" }));
  await user.click(await screen.findByRole("menuitem", { name: "Leave Late night" }));
  expect(sent.at(-1)).toMatchObject({ method: "POST", path: "/api/room/leave", body: {} });
  expect(await screen.findByRole("heading", { level: 1, name: "Pick a room" })).toBeInTheDocument();
});

it("opens every room at /rooms, even while you're sitting in one, and Back to it goes home", async () => {
  const { user, sent } = openRoom(OWNER, [ME, SAM], "/rooms");
  const library = await screen.findByRole("button", { name: "Library, 2 of 6 here, you’re here" });
  expect(within(library).getByText("Back to it")).toBeInTheDocument();
  expect(within(screen.getByRole("navigation", { name: "Pages" })).getByRole("link", { name: "Room" })).toHaveAttribute("aria-current", "page");
  await user.click(library);
  await waitFor(() => expect(screen.getByRole("status", { name: "Path" })).toHaveTextContent(/^\/$/));
  expect(sent.map((request) => request.path)).not.toContain("/api/room/sit"); // already there
});

it("lights the Talking chip on a room where someone's talking to everyone", async () => {
  serveApi({ "GET /api/me": answer({ user: OWNER }) });
  render(
    <MemoryRouter initialEntries={["/rooms"]}>
      <App />
    </MemoryRouter>,
  );
  FakeEventSource.latest?.send({ ...makeSnapshot(makeFocus()), room: makeRoom([ME, KAI], [ROOM_LIST[0], { ...ROOM_LIST[1], talking: true }, ROOM_LIST[2], ROOM_LIST[3]]) });
  const cafe = await screen.findByRole("button", { name: "Café, 1 of 6 here" });
  expect(within(cafe).getByText("Talking")).toHaveClass("picker-talking");
  expect(within(screen.getByRole("button", { name: /^Library/ })).queryByText("Talking")).toBeNull();
});

it("puts your goal's ring on your own seat's chip, and only yours", async () => {
  openRoom(OWNER, [ME, SAM], "/", { goal_minutes: 240, today: { working_seconds: 9600, phone_seconds: 0, pickups: 0, longest_streak_seconds: 0, first_seen: null } });
  const mine = await screen.findByRole("article", { name: "Dayan, you" });
  expect(mine.querySelector(".seat-chip")).toHaveTextContent(/^2h 40m of 4h$/);
  expect(mine.querySelector(".seat-chip .goal-ring")).not.toBeNull();
  const sam = screen.getByRole("article", { name: "Sam, on the phone" });
  expect(sam.querySelector(".seat-chip")).toHaveTextContent(/^1h 48m today$/);
  expect(sam.querySelector(".goal-ring")).toBeNull();
});

it("keeps your seat's plain total with no goal", async () => {
  openRoom(OWNER, [ME], "/", { goal_minutes: null });
  const mine = await screen.findByRole("article", { name: "Dayan, you" });
  expect(mine.querySelector(".seat-chip")).toHaveTextContent(/^3h 12m today$/);
  expect(mine.querySelector(".goal-ring")).toBeNull();
});
