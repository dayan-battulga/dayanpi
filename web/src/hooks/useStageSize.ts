import { useLayoutEffect, useState, type RefObject } from "react";

// A room squeezed under a short window still gets seats you can read.
const STAGE_MIN_PX = 120;

export interface StageSize {
  width: number;
  height: number;
}

// The room's stage (Room.dc.html): as wide as its box, and as tall as the window leaves under it less `bottom`, so the
// seats always fit and the room never scrolls. Measured again when the window or the room around it changes size, which
// covers the head growing a line.
export function useStageSize(stage: RefObject<HTMLElement | null>, bottom: number): StageSize {
  const [size, setSize] = useState<StageSize>({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = stage.current;
    const measure = () => {
      const box = element?.getBoundingClientRect();
      if (box != null) {
        const height = Math.max(STAGE_MIN_PX, Math.floor(window.innerHeight - (box.top + window.scrollY) - bottom));
        setSize((before) => (before.width === box.width && before.height === height ? before : { width: box.width, height }));
      }
    };
    measure();
    window.addEventListener("resize", measure);
    const watcher = typeof ResizeObserver === "undefined" || element?.parentElement == null ? null : new ResizeObserver(measure);
    if (element?.parentElement != null) {
      watcher?.observe(element.parentElement);
    }
    return () => {
      window.removeEventListener("resize", measure);
      watcher?.disconnect();
    };
  }, [stage, bottom]);
  return size;
}
