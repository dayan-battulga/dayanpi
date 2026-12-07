import { useEffect } from "react";
import type { Talk } from "@/hooks/useTalk";
import { EVERYONE } from "@/lib/talk";
import type { Seat } from "@/lib/types";

// Your mic stays on from page to page, and while the tab is in the background, until one of these turns it off: Esc
// (except while you're typing, where Esc cancels the edit), its buttons, or the one person you're talking to no longer
// hearing you (gone, or direct talk turned off). The frame runs it, so it holds on every page.
export function useMicStops(talk: Talk, seats: Seat[]): void {
  const { stop, target } = talk;
  useEffect(() => {
    const stopOnEsc = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && (event.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName));
      if (event.key === "Escape" && !typing) {
        stop();
      }
    };
    window.addEventListener("keydown", stopOnEsc);
    return () => window.removeEventListener("keydown", stopOnEsc);
  }, [stop]);
  const listener = seats.find((seat) => seat.username === target);
  const lostListener = target != null && target !== EVERYONE && !(listener != null && listener.here && listener.talk === true);
  useEffect(() => {
    if (lostListener) {
      stop();
    }
  }, [lostListener, stop]);
}
