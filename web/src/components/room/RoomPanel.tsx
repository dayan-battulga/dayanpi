import { m, useReducedMotionConfig } from "motion/react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { DialMotion } from "@/components/queue/Dial";
import { QueueContents, QueueStripButton, type QueueSetup } from "@/components/queue/FocusQueue";
import { NotepadContents, NotepadIcon, countShown } from "@/components/room/Notepad";
import { EdgePanel } from "@/components/shared/EdgePanel";
import { useFocusQueue } from "@/hooks/useFocusQueue";
import { listQueueOrder } from "@/lib/focusQueue";
import { SPRINGS } from "@/lib/motion";
import { SHOW_EVERY_PRIORITY } from "@/lib/todos";
import type { FocusStatus } from "@/lib/types";

export const NOTEPAD_PX = 340; // its width until you drag it
const NOTEPAD_MIN_PX = 260;
const NOTEPAD_MAX_SHARE = 0.25; // of the window, and never narrower than NOTEPAD_PX
const RESIZE_KEYS: Partial<Record<string, number>> = { ArrowLeft: 20, ArrowRight: -20 }; // the handle is on the left
const FOLD_MS = 320; // the queue's dial shrinks toward the strip's ring, then the panel folds
const ARRIVE_MS = 800; // opened from the strip, the dial grows out of where its ring was

// The notepad's width, kept between its narrowest and a quarter of the window.
export function fitNotepadWidth(width: number, windowWidth: number): number {
  const widest = Math.max(NOTEPAD_PX, Math.round(windowWidth * NOTEPAD_MAX_SHARE));
  return Math.min(widest, Math.max(NOTEPAD_MIN_PX, Math.round(width)));
}

export type Resize = (width: number, finished: boolean) => void;

// The notepad's left edge: drag it, or focus it and use the arrow keys, to make the notepad wider or narrower. The
// notepad sits on the window's right edge, so its width is whatever lies right of the pointer.
function ResizeHandle({ width, onResize }: { width: number; onResize: Resize }) {
  const widthAt = (event: PointerEvent<HTMLDivElement>) => document.documentElement.clientWidth - event.clientX;
  const startDragging = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault(); // or the drag selects the page's text
    event.currentTarget.setPointerCapture(event.pointerId);
    onResize(widthAt(event), false);
  };
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      onResize(widthAt(event), false);
    }
  };
  const stopDragging = (event: PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
      onResize(widthAt(event), true);
    }
  };
  const nudge = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = RESIZE_KEYS[event.key];
    if (step != null) {
      event.preventDefault();
      onResize(width + step, true);
    }
  };
  return (
    <div
      role="separator"
      tabIndex={0}
      className="rail-resize"
      aria-orientation="vertical"
      aria-label="Notepad width"
      aria-valuenow={width}
      aria-valuemin={NOTEPAD_MIN_PX}
      aria-valuemax={fitNotepadWidth(Infinity, document.documentElement.clientWidth)}
      aria-valuetext={`${width} pixels`}
      title="Drag to resize"
      onPointerDown={startDragging}
      onPointerMove={drag}
      onPointerUp={stopDragging}
      onPointerCancel={stopDragging}
      onKeyDown={nudge}
    />
  );
}

export type RoomApp = "notepad" | "queue";

const PANEL_TABS: { app: RoomApp; label: string }[] = [
  { app: "notepad", label: "To-dos" },
  { app: "queue", label: "Focus queue" },
];

interface RoomPanelProps {
  focus: FocusStatus | undefined; // your own desk's: only you ever see these
  now: number;
  receivedAt: number;
  app: RoomApp; // which one is open
  onApp: (app: RoomApp) => void;
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
  width: number;
  onResize: Resize;
  queueSetup: QueueSetup;
}

// From 1280 px, on the Room: your notepad or your focus queue, pinned to the window's right edge in the room sidebar's
// panel, as wide as you drag it, with To-dos and Focus queue tabs in its head (RoomFill.dc.html). Folded (FocusQ.dc.html's Folded moment), two labeled
// buttons: To-dos with how many the notepad lists, and FocusQ with the running task's ring.
export function RoomPanel({ focus, now, receivedAt, app, onApp, collapsed, onCollapse, width, onResize, queueSetup }: RoomPanelProps) {
  const [kept, setKept] = useState<string[]>([]);
  const control = useFocusQueue(focus, now, receivedAt);
  const order = listQueueOrder(control.todos, focus?.notepad ?? SHOW_EVERY_PRIORITY, kept, control.queue.task_id, control.queue.order);
  const count = countShown(focus, kept);
  const reduced = useReducedMotionConfig();
  const [motion, setMotion] = useState<DialMotion>(null);
  const collapse = useRef(onCollapse);
  collapse.current = onCollapse;
  useEffect(() => {
    const finish = () => {
      setMotion(null);
      if (motion === "leave") {
        collapse.current(true);
      }
    };
    const timer = motion == null ? undefined : window.setTimeout(finish, motion === "leave" ? FOLD_MS : ARRIVE_MS);
    return () => window.clearTimeout(timer);
  }, [motion]);
  const open = (picked: RoomApp) => {
    onApp(picked);
    onCollapse(false);
    setMotion(picked === "queue" && !reduced ? "arrive" : null);
  };
  // The focus queue folds after its dial has shrunk away; the notepad folds at once.
  const fold = (folding: boolean) => {
    if (folding && app === "queue" && !reduced) {
      setMotion("leave");
    } else {
      onCollapse(folding);
    }
  };
  const strip = (
    <>
      <button type="button" className="strip-app" aria-label={`Open the notepad: ${count} to-dos`} onClick={() => open("notepad")}>
        <span className="strip-app-icon">
          <NotepadIcon />
          {count > 0 && (
            <span className="notepad-count" aria-hidden="true">
              {count}
            </span>
          )}
        </span>
        <span className="strip-app-label">To-dos</span>
      </button>
      <span className="strip-divider" aria-hidden="true" />
      <QueueStripButton control={control} order={order} onOpen={() => open("queue")} />
    </>
  );
  const tabs = (
    <div className="tabs panel-tabs" role="group" aria-label="Show">
      {PANEL_TABS.map((tab) => (
        <button key={tab.app} type="button" className="tab" aria-pressed={tab.app === app} onClick={() => onApp(tab.app)}>
          {tab.app === app && <m.span layoutId="panel-tab-pill" className="tab-pill" transition={SPRINGS.toggle} />}
          {tab.label}
        </button>
      ))}
    </div>
  );
  return (
    <EdgePanel
      title={app === "notepad" ? "Notepad" : "Focus queue"}
      head={tabs}
      stripLabel="Notepad and focus queue"
      foldLabel={app === "notepad" ? "Fold the notepad" : "Fold the focus queue"}
      className="rail-notepad"
      width={width}
      edge={<ResizeHandle width={width} onResize={onResize} />}
      collapsed={collapsed}
      onCollapse={fold}
      strip={strip}
    >
      <div key={app} className="rail-app">
        {app === "notepad" ? <NotepadContents focus={focus} now={now} kept={kept} setKept={setKept} /> : <QueueContents control={control} order={order} now={now} setup={queueSetup} motion={motion} />}
      </div>
    </EdgePanel>
  );
}
