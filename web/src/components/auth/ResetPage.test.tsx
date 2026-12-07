import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { ResetPage } from "@/components/auth/ResetPage";
import { loadPage } from "@/lib/navigation";
import { answer, serveApi } from "@/test/fakeApi";
import { MEMBER } from "@/test/fixtures";

vi.mock("@/lib/navigation", () => ({ loadPage: vi.fn() }));

const SAM = { "POST /api/reset/check": answer({ username: "sam" }) };

function renderReset() {
  render(
    <MemoryRouter initialEntries={["/reset/R3set_code-x"]}>
      <Routes>
        <Route path="/reset/:code" element={<ResetPage />} />
      </Routes>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

async function fillIn(user: ReturnType<typeof userEvent.setup>, password: string, again: string) {
  await user.type(await screen.findByLabelText("New password"), password);
  await user.type(screen.getByLabelText("Type it again"), again);
  await user.click(screen.getByRole("button", { name: "Save and sign in" }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(loadPage).mockClear();
});

it("says whose account the link is for, then saves the new password and signs in", async () => {
  const sent = serveApi({ ...SAM, "POST /api/reset": answer({ user: MEMBER }) });
  const user = renderReset();
  expect(await screen.findByText("sam")).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Pick a new password");
  await fillIn(user, "lamplight-42", "lamplight-42");
  expect(sent.map((request) => request.body)).toEqual([{ code: "R3set_code-x" }, { code: "R3set_code-x", password: "lamplight-42" }]);
  expect(loadPage).toHaveBeenCalledWith("/");
});

it("checks the two passwords match and are long enough before sending", async () => {
  const sent = serveApi(SAM);
  const user = renderReset();
  await fillIn(user, "lamplight-42", "lamplight-43");
  expect(await screen.findByRole("alert")).toHaveTextContent("don’t match");
  await user.clear(screen.getByLabelText("New password"));
  await user.clear(screen.getByLabelText("Type it again"));
  await fillIn(user, "short", "short");
  expect(await screen.findByRole("alert")).toHaveTextContent("at least 10 characters");
  expect(sent).toHaveLength(1);
});

it("trades the form for why when the link is used up or too old", async () => {
  serveApi({ "POST /api/reset/check": answer({ detail: "this reset link doesn't work any more" }, 404) });
  renderReset();
  expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("This reset link expired");
  expect(screen.getByRole("link", { name: "Back to sign in" })).toHaveAttribute("href", "/login");
  expect(screen.queryByLabelText("New password")).toBeNull();
});
