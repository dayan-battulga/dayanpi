import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "@/App";
import { LoginPage } from "@/components/auth/LoginPage";
import { Header } from "@/components/header/Header";
import { SignPage } from "@/components/sign/SignPage";
import { DEFAULT_SHARING } from "@/hooks/useSharing";
import { loadPage } from "@/lib/navigation";
import type { FocusState, LampColor, User } from "@/lib/types";
import { answer, serveApi } from "@/test/fakeApi";
import { FakeEventSource } from "@/test/fakeStream";
import { MEMBER, OWNER, makeFocus, makeSnapshot } from "@/test/fixtures";

vi.mock("@/lib/navigation", () => ({ loadPage: vi.fn() }));

function renderHeader(user: User | null, lamp: FocusState | null = null, color: LampColor = "teal") {
  render(
    <MemoryRouter initialEntries={["/me"]}>
      <Header connection="connected" lampState={lamp} lampColor={color} user={user} phone={false} onOpenPalette={() => {}} />
    </MemoryRouter>,
  );
  const clicker = userEvent.setup();
  return clicker;
}

const realMatchMedia = window.matchMedia;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(loadPage).mockClear();
  window.localStorage.clear();
  window.matchMedia = realMatchMedia;
  document.documentElement.dataset.theme = "light";
  delete document.documentElement.dataset.themePick;
});

it("shows who's signed in as a round initial, with Settings and Sign out in its menu", async () => {
  const sent = serveApi({ "POST /api/logout": answer({ status: "ok" }) });
  const user = renderHeader(OWNER);
  const account = screen.getByRole("button", { name: "Account: Dayan" });
  expect(account).toHaveTextContent(/^D$/);

  await user.click(account);

  expect(screen.getByRole("menuitem", { name: "Settings" })).toHaveAttribute("href", "/settings");
  await user.click(screen.getByRole("menuitem", { name: "Sign out" }));
  expect(sent).toEqual([{ method: "POST", path: "/api/logout", headers: { "Content-Type": "application/json" }, body: {} }]);
  expect(loadPage).toHaveBeenCalledWith("/welcome");
});

it("takes you to all the rooms from the wordmark, with the Room tab still current", async () => {
  vi.stubGlobal("EventSource", FakeEventSource);
  serveApi({ "GET /api/me": answer({ user: OWNER }), "GET /api/focus": answer({ segments: [] }) });
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={["/me"]}>
      <App />
    </MemoryRouter>,
  );
  FakeEventSource.latest?.send(makeSnapshot(makeFocus({ room: 1 })));
  const wordmark = screen.getByRole("link", { name: "dayanpi: all rooms" });
  expect(wordmark).toHaveAttribute("href", "/rooms");

  await user.click(wordmark);

  expect(await screen.findByRole("heading", { name: "Pick a room" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Room" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link", { name: "Desk" })).not.toHaveAttribute("aria-current");
});

it("has no menu before /api/me answers, and no Pi tab until it says you're the owner", () => {
  renderHeader(null);
  expect(screen.queryByRole("button", { name: /^Account/ })).toBeNull();
  expect(screen.getByRole("link", { name: "Desk" })).toHaveAttribute("aria-current", "page");
  expect(screen.queryByRole("link", { name: "Pi" })).toBeNull();
});

it("never shows a member the Pi tab", () => {
  renderHeader(MEMBER);
  expect(screen.getByRole("button", { name: "Account: Sam" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Pi" })).toBeNull();
});

it("goes round System, Light and Dark from the theme button and remembers the pick", async () => {
  const user = renderHeader(OWNER);

  await user.click(screen.getByRole("button", { name: "Theme: System. Switch to light" })); // where everyone starts
  expect([document.documentElement.dataset.theme, window.localStorage.getItem("dayanpi.theme")]).toEqual(["light", "light"]);
  await user.click(screen.getByRole("button", { name: "Theme: Light. Switch to dark" }));
  expect([document.documentElement.dataset.theme, window.localStorage.getItem("dayanpi.theme")]).toEqual(["dark", "dark"]);
  await user.click(screen.getByRole("button", { name: "Theme: Dark. Switch to system" }));
  expect([document.documentElement.dataset.theme, window.localStorage.getItem("dayanpi.theme")]).toEqual(["light", "system"]); // the device's, here light
  expect(screen.getByRole("button", { name: "Theme: System. Switch to light" })).toHaveAttribute("data-pick", "system");
});

it("follows the device live on System, and leaves a pick of your own alone", async () => {
  const media = { matches: false, listeners: new Set<(event: MediaQueryListEvent) => void>() };
  window.matchMedia = (query: string) =>
    ({ ...realMatchMedia(query), matches: media.matches, addEventListener: (_: string, listener: (event: MediaQueryListEvent) => void) => media.listeners.add(listener), removeEventListener: () => {} }) as unknown as MediaQueryList;
  const turnDevice = (dark: boolean) => {
    media.matches = dark;
    act(() => media.listeners.forEach((listener) => listener({ matches: dark } as MediaQueryListEvent)));
  };
  const user = renderHeader(OWNER);

  turnDevice(true);
  expect(document.documentElement.dataset.theme).toBe("dark"); // sunset: no click, no reload
  turnDevice(false);
  expect(document.documentElement.dataset.theme).toBe("light");
  await user.click(screen.getByRole("button", { name: "Theme: System. Switch to light" }));
  turnDevice(true);
  expect(document.documentElement.dataset.theme).toBe("light"); // your pick wins
  await user.click(screen.getByRole("button", { name: "Theme: Light. Switch to dark" }));
  await user.click(screen.getByRole("button", { name: "Theme: Dark. Switch to system" }));
  expect(document.documentElement.dataset.theme).toBe("dark"); // back on System: the device's again
});

// The wordmark's d: its round part is the tab icon's lamp, painted from the dark palette (.icon-palette), whose shades
// lamps.test.ts checks against the tab icon files.
const lampColor = () => screen.getByRole("img", { name: "dayanpi" }).querySelector<SVGCircleElement>("circle")?.style.fill;

it.each([
  ["working", "teal", "var(--lamp-teal)"],
  ["working", "pink", "var(--lamp-pink)"],
  ["working", "white", "currentcolor"], // the wordmark's own ink, a plain d (the style lowercases it)
  ["phone", "pink", "var(--phone)"], // your color is only for focused
  ["away", "pink", "var(--away)"],
  ["unknown", "pink", "var(--muted)"],
  [null, "teal", "var(--muted)"],
] as [FocusState | null, LampColor, string][])("draws the wordmark's lamp for %s with a %s lamp in the tab icon's color, read as dayanpi", (state, color, fill) => {
  renderHeader(OWNER, state, color);
  expect(lampColor()).toBe(fill);
  expect(screen.getByRole("img", { name: "dayanpi" }).querySelector("svg")).toHaveClass("icon-palette");
  expect(screen.getByRole("img", { name: "dayanpi" })).toHaveTextContent("ayanpi");
});

it("lights the top bar's lamp from the same state as the tab icon, and the desk sign's too", async () => {
  vi.stubGlobal("EventSource", FakeEventSource);
  serveApi({ "GET /api/me": answer({ user: OWNER }), "GET /api/focus": answer({ segments: [] }) });
  const shown = render(
    <MemoryRouter initialEntries={["/me"]}>
      <App />
    </MemoryRouter>,
  );
  expect(lampColor()).toBe("var(--muted)"); // nothing from the stream yet
  FakeEventSource.latest?.send(makeSnapshot(makeFocus({ state: "phone" })));
  await waitFor(() => expect(lampColor()).toBe("var(--phone)"));
  FakeEventSource.latest?.send(makeSnapshot(makeFocus({ state: "working", sharing: { ...DEFAULT_SHARING, lamp: "sky" } })));
  await waitFor(() => expect(lampColor()).toBe("var(--lamp-sky)")); // your lamp color while focused
  shown.unmount();

  render(<SignPage />);
  FakeEventSource.latest?.send(makeSnapshot(makeFocus({ state: "away" })));
  await waitFor(() => expect(lampColor()).toBe("var(--away)"));
});

it("keeps the lamp gray signed out", () => {
  render(
    <MemoryRouter initialEntries={["/login"]}>
      <LoginPage />
    </MemoryRouter>,
  );
  expect(lampColor()).toBe("var(--muted)");
});
