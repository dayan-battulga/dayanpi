import { Monitor, Moon, Sun } from "lucide-react";
import { NEXT_PICK, useTheme, type ThemePick } from "@/hooks/useTheme";

const PICK_NAMES: Record<ThemePick, string> = { system: "System", light: "Light", dark: "Dark" };

// One button, three picks: System (until you choose: your device's light or dark, followed live), Light and Dark. The
// icon is your pick, and a click goes to the next one.
export function ThemeToggle() {
  const { pick, cycleTheme } = useTheme();
  const name = `Theme: ${PICK_NAMES[pick]}`;
  return (
    <button
      type="button"
      id="theme-toggle"
      className="icon-button"
      data-pick={pick}
      aria-label={`${name}. Switch to ${PICK_NAMES[NEXT_PICK[pick]].toLowerCase()}`}
      title={name}
      onClick={cycleTheme}
    >
      <Monitor className="icon-system" size={18} strokeWidth={1.8} aria-hidden="true" />
      <Sun className="icon-sun" size={18} strokeWidth={1.8} aria-hidden="true" />
      <Moon className="icon-moon" size={18} strokeWidth={1.8} aria-hidden="true" />
    </button>
  );
}
