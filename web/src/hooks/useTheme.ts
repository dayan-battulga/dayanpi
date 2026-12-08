import { useEffect, useSyncExternalStore } from "react";
import { readStored, writeStored } from "@/lib/storage";

type Theme = "light" | "dark";
export type ThemePick = "system" | Theme;

const THEME_FADE_MS = 700;
const DARK_QUERY = "(prefers-color-scheme: dark)";
// The button's round: follow the device, always light, always dark, and back.
export const NEXT_PICK: Record<ThemePick, ThemePick> = { system: "light", light: "dark", dark: "system" };

export interface ThemeControl {
  theme: Theme; // what's showing
  pick: ThemePick; // what you chose; "system" (until you choose) follows the device
  cycleTheme: () => void;
}

// data-theme on <html> is the only copy of what's showing, so the top bar's button and ⌘K's command never disagree.
const themeListeners = new Set<() => void>();
let fadeTimer: number | undefined;

function readTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

// Your pick: this visit's (kept on <html>, so the button still goes round when the browser won't store anything), else
// the stored one. Anything else, like nothing stored yet, is "system".
function readPick(): ThemePick {
  const pick = document.documentElement.dataset.themePick ?? readStored("theme", null);
  return pick === "light" || pick === "dark" ? pick : "system";
}

function readDeviceTheme(): Theme {
  return window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

function watchTheme(onChange: () => void): () => void {
  themeListeners.add(onChange);
  return () => themeListeners.delete(onChange);
}

// Fades the colors only while switching, so live updates never pay for it.
function applyTheme(next: Theme): void {
  const root = document.documentElement;
  root.classList.add("theme-fade");
  window.clearTimeout(fadeTimer);
  fadeTimer = window.setTimeout(() => root.classList.remove("theme-fade"), THEME_FADE_MS);
  root.dataset.theme = next;
  themeListeners.forEach((listener) => listener());
}

// index.html sets data-theme before the first paint: your pick if you made one, else the device's. This keeps it, and
// follows the device live while the pick is "system".
export function useTheme(): ThemeControl {
  const theme = useSyncExternalStore(watchTheme, readTheme);
  const pick = useSyncExternalStore(watchTheme, readPick);

  useEffect(() => {
    const media = window.matchMedia(DARK_QUERY);
    const followDevice = (event: MediaQueryListEvent) => {
      if (readPick() === "system") {
        applyTheme(event.matches ? "dark" : "light");
      }
    };
    media.addEventListener("change", followDevice);
    return () => media.removeEventListener("change", followDevice);
  }, []);

  const cycleTheme = () => {
    const next = NEXT_PICK[readPick()];
    document.documentElement.dataset.themePick = next;
    writeStored("theme", next);
    applyTheme(next === "system" ? readDeviceTheme() : next);
  };
  return { theme, pick, cycleTheme };
}
