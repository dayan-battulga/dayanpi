import { act, render } from "@testing-library/react";
import { expect, it } from "vitest";
import { SoundBars } from "@/components/room/TalkControl";
import { publishLevel } from "@/lib/talkLevel";

it("moves with that voice's loudness: up at once, down softly, and not at all for someone else's", () => {
  const { container } = render(<SoundBars voice="sam" />);
  const bars = container.querySelector(".talk-bars") as HTMLElement;
  expect(bars.style.getPropertyValue("--talk-level")).toBe("");
  act(() => publishLevel("sam", 0.8));
  expect(bars.style.getPropertyValue("--talk-level")).toBe("0.800");
  act(() => publishLevel("sam", 0));
  expect(bars.style.getPropertyValue("--talk-level")).toBe("0.680");
  act(() => publishLevel("alex", 1));
  expect(bars.style.getPropertyValue("--talk-level")).toBe("0.680");
});
