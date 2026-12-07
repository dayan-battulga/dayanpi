import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { QueueContents, QueueIcon, QueueStripButton } from "@/components/queue/FocusQueue";
import { NotepadContents, NotepadIcon, countShown } from "@/components/room/Notepad";
import { EdgePanel } from "@/components/shared/EdgePanel";
import { useFocusQueue } from "@/hooks/useFocusQueue";
import { listQueueOrder } from "@/lib/focusQueue";
import { SHOW_EVERY_PRIORITY } from "@/lib/todos";
import type { FocusStatus } from "@/lib/types";

export const NOTEPAD_PX = 340; // its width until you drag it
const NOTEPAD_MIN_PX = 260;
const NOTEPAD_MAX_SHARE = 0.25; // of the window, and never narrower than NOTEPAD_PX
const RESIZE_KEYS: Partial<Record<string, number>> = { ArrowLeft: 20, ArrowRight: -20 }; // the handle is on the left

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
}

// From 1280 px, on the Room: your notepad or your focus queue, pinned to the window's right edge in the room sidebar's
// panel, as wide as you drag it, with a button in its head for the other one. Folded (Folded.dc.html), two labeled
// buttons: To-dos with how many the notepad lists, and FocusQ with the running task's ring.
export function RoomPanel({ focus, now, receivedAt, app, onApp, collapsed, onCollapse, width, onResize }: RoomPanelProps) {
  const [kept, setKept] = useState<string[]>([]);
  const control = useFocusQueue(focus, now, receivedAt);
  const order = listQueueOrder(control.todos, focus?.notepad ?? SHOW_EVERY_PRIORITY, kept, control.queue.task_id);
  const count = countShown(focus, kept);
  const open = (picked: RoomApp) => {
    onApp(picked);
    onCollapse(false);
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
  const other =
    app === "notepad" ? (
      <button type="button" className="rail-toggle" aria-label="Open the focus queue" onClick={() => onApp("queue")}>
        <QueueIcon size={20} />
      </button>
    ) : (
      <button type="button" className="rail-toggle" aria-label="Open the notepad" onClick={() => onApp("notepad")}>
        <NotepadIcon />
      </button>
    );
  return (
    <EdgePanel
      title={app === "notepad" ? "Notepad" : "Focus queue"}
      titleId="room-panel-title"
      stripLabel="Notepad and focus queue"
      foldLabel={app === "notepad" ? "Fold the notepad" : "Fold the focus queue"}
      className="rail-notepad"
      width={width}
      edge={<ResizeHandle width={width} onResize={onResize} />}
      actions={other}
      collapsed={collapsed}
      onCollapse={onCollapse}
      strip={strip}
    >
      {app === "notepad" ? <NotepadContents focus={focus} now={now} kept={kept} setKept={setKept} /> : <QueueContents control={control} order={order} now={now} />}
    </EdgePanel>
  );
}
