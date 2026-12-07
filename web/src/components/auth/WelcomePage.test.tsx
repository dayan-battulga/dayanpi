import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useParams } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { ForgotPage } from "@/components/auth/ForgotPage";
import { WelcomePage } from "@/components/auth/WelcomePage";
import { serveApi } from "@/test/fakeApi";

function JoinCode() {
  const { code } = useParams();
  return <p>join {code}</p>;
}

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/welcome" element={<WelcomePage />} />
        <Route path="/forgot" element={<ForgotPage />} />
        <Route path="/join/:code" element={<JoinCode />} />
      </Routes>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

afterEach(() => vi.unstubAllGlobals());

it("is the front door: what the place is and Sign in, with nobody's data and no calls to the Pi", async () => {
  const sent = serveApi({});
  renderAt("/welcome");
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Study together, quietly.");
  expect(screen.getAllByRole("link", { name: "Sign in" }).map((link) => link.getAttribute("href"))).toEqual(["/login", "/login"]);
  expect(sent).toEqual([]);
});

it.each([
  ["a pasted link", "https://dayoon.tail279594.ts.net/join/Inv1te_code-x"],
  ["a link with a stray slash", "dayoon.tail279594.ts.net/join/Inv1te_code-x/"],
  ["the bare code", "Inv1te_code-x"],
])("takes %s to its join page", async (_case, pasted) => {
  serveApi({});
  const user = renderAt("/welcome");
  await user.click(screen.getByRole("button", { name: "I have an invite" }));
  await user.type(screen.getByLabelText("Your invite link"), pasted);
  await user.click(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByText("join Inv1te_code-x")).toBeInTheDocument();
});

it("says so when what's pasted isn't an invite link", async () => {
  serveApi({});
  const user = renderAt("/welcome");
  await user.click(screen.getByRole("button", { name: "I have an invite" }));
  await user.type(screen.getByLabelText("Your invite link"), "https://example.com/join/a/b");
  await user.click(screen.getByRole("button", { name: "Continue" }));
  expect(screen.getByRole("alert")).toHaveTextContent("doesn’t look like an invite link");
});

it("explains a forgotten password without naming anyone", () => {
  renderAt("/forgot");
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Forgot your password?");
  expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["1Send the owner your username", "2Open the link and pick a new password"]);
  expect(screen.getByRole("link", { name: "Back to sign in" })).toHaveAttribute("href", "/login");
});
