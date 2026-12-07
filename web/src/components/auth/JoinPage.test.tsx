import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { JoinPage } from "@/components/auth/JoinPage";
import { loadPage } from "@/lib/navigation";
import { answer, serveApi, type Route as ApiRoute } from "@/test/fakeApi";
import { MEMBER } from "@/test/fixtures";

vi.mock("@/lib/navigation", () => ({ loadPage: vi.fn() }));

const LABELED = { "POST /api/join/check": answer({ label: "Maya", by: "Dayan" }) };

function renderJoin() {
  render(
    <MemoryRouter initialEntries={["/join/Inv1te_code-x"]}>
      <Routes>
        <Route path="/join/:code" element={<JoinPage />} />
      </Routes>
    </MemoryRouter>,
  );
  const user = userEvent.setup();
  return user;
}

async function fillIn(user: ReturnType<typeof userEvent.setup>, password: string) {
  await user.clear(await screen.findByLabelText("Name"));
  await user.type(screen.getByLabelText("Name"), "Sam");
  await user.type(screen.getByLabelText("Username"), "sam");
  await user.type(screen.getByLabelText("Password"), password);
  await user.click(screen.getByRole("button", { name: "Join" }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(loadPage).mockClear();
});

it("says the 10-character minimum before you type, and checks it before sending", async () => {
  const sent = serveApi(LABELED);
  const user = renderJoin();
  const password = await screen.findByLabelText("Password");
  expect(password).toHaveAttribute("placeholder", "At least 10 characters");
  expect(password).toHaveAttribute("autocomplete", "new-password");

  await fillIn(user, "short");

  expect(await screen.findByRole("alert")).toHaveTextContent("at least 10 characters");
  expect(sent.map((request) => request.path)).toEqual(["/api/join/check"]);
});

it("makes the account with the code from the link, then goes to the dashboard", async () => {
  const sent = serveApi({ ...LABELED, "POST /api/join": answer({ user: MEMBER }) });
  const user = renderJoin();
  await fillIn(user, "a long password");
  expect(sent[0].body).toEqual({ code: "Inv1te_code-x" }); // the check, with the code in the body too
  expect(sent[1].body).toEqual({ code: "Inv1te_code-x", display_name: "Sam", username: "sam", password: "a long password" });
  expect(sent[1].headers).toEqual({ "Content-Type": "application/json" });
  expect(loadPage).toHaveBeenCalledWith("/");
});

it("says hi to whoever the invite is for, says who sent it and fills in their name", async () => {
  serveApi(LABELED);
  renderJoin();
  expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Hi, Maya");
  expect(screen.getByText("Dayan invited you")).toBeInTheDocument();
  expect(screen.getByLabelText("Name")).toHaveValue("Maya");
  expect(screen.getByLabelText("Name")).toHaveAccessibleDescription("It’s what the room sees. Filled in from the invite.");
});

it("shows why straight away when the link already doesn't work", async () => {
  serveApi({ "POST /api/join/check": answer({ detail: "this invite doesn't work any more" }, 404) });
  renderJoin();
  expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("This invite expired");
  expect(screen.queryByRole("textbox")).toBeNull();
});

it.each<[string, ApiRoute, string, string]>([
  ["used up or past its week", answer({ detail: "this invite doesn't work any more" }, 404), "This invite expired", "Invites work once and last a week. Ask the owner for a new one."],
  ["past the last account", answer({ detail: "there's no room for another account" }, 403), "No room for another account", "All 24 accounts are taken. Ask the owner to free one up."],
])("trades the form for why when the invite is %s, with the way back", async (_case, route, title, text) => {
  serveApi({ ...LABELED, "POST /api/join": route });
  const user = renderJoin();
  await fillIn(user, "a long password");
  expect(await screen.findByRole("heading", { level: 1, name: title })).toBeInTheDocument();
  expect(screen.getByText(text)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Back to sign in" })).toHaveAttribute("href", "/login");
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(loadPage).not.toHaveBeenCalled();
});

it.each<[string, ApiRoute]>([
  ["that username is taken", answer({ detail: "that username is taken" }, 409)],
  [
    "username: a username is 2 to 32 of a-z, 0-9, _ . - and starts with a letter or a digit",
    answer({ detail: [{ type: "value_error", loc: ["body", "username"], msg: "Value error, a username is 2 to 32 of a-z, 0-9, _ . - and starts with a letter or a digit" }] }, 422),
  ],
])("shows the Pi's answer plainly: %s", async (shown, route) => {
  serveApi({ ...LABELED, "POST /api/join": route });
  const user = renderJoin();
  await fillIn(user, "a long password");
  expect(await screen.findByRole("alert")).toHaveTextContent(shown);
  expect(loadPage).not.toHaveBeenCalled();
});
