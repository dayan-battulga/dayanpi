import type { CSSProperties, ReactNode } from "react";
import type { RingPart } from "@/lib/focusQueue";

// The focus queue's dial (FocusQ's Dial board), drawn on a 240 box that shrinks with a narrow panel: the arc on r 104,
// over time's lap on r 116. dashboard.css repeats these two circumferences in its keyframes.
export const DIAL_C = 2 * Math.PI * 104;
const LAP_C = 2 * Math.PI * 116;
const MINI_C = 2 * Math.PI * 14;
const SETUP_C = 2 * Math.PI * 24;

// How the dial comes and goes with the panel: growing out of the folded strip's ring, or shrinking back into it.
export type DialMotion = "arrive" | "leave" | null;

interface TaskDialProps {
  progress: number; // 0 to 1, against the planned time
  overShare: number; // 0 to 1, the warm lap past it
  over: boolean;
  paused: boolean;
  ripple: boolean; // the plan just ran out on this page: one warm ripple
  minute: number; // whole minutes on the stopwatch: the bead's glow pulses once as each one starts
  motion: DialMotion;
  children: ReactNode; // the stopwatch and the planned time, in the middle
}

// The task on the stopwatch: the arc creeps round with a bead at its tip whose glow swells once a minute, and past the
// planned time the bead steps out onto a thin warm lap. Nothing here moves between those moments: an always-on glow
// or glide kept the compositor drawing every frame, about 15% more CPU than the queue before it.
export function TaskDial({ progress, overShare, over, paused, ripple, minute, motion, children }: TaskDialProps) {
  const turn = over ? 360 + overShare * 360 : progress * 360;
  return (
    <div className="dial" data-over={over || undefined} data-paused={paused || undefined} data-motion={motion ?? undefined}>
      <svg className="dial-ring" viewBox="0 0 240 240" aria-hidden="true">
        <circle className="dial-track dial-draw" cx="120" cy="120" r="104" />
        <circle className="dial-arc" cx="120" cy="120" r="104" style={{ strokeDasharray: DIAL_C, strokeDashoffset: DIAL_C * (1 - progress) }} />
        {over && <circle className="dial-lap" cx="120" cy="120" r="116" style={{ strokeDasharray: LAP_C, strokeDashoffset: LAP_C * (1 - overShare) }} />}
      </svg>
      <span className="dial-head" style={{ transform: `rotate(${turn.toFixed(2)}deg)` }} aria-hidden="true">
        <span className="dial-bead">
          <span className="dial-halo" key={minute} />
          <span className="dial-pin" />
        </span>
      </span>
      {ripple && <span className="dial-ripple" aria-hidden="true" />}
      <div className="dial-center">{children}</div>
    </div>
  );
}

interface BreakDialProps {
  left: number; // 0 to 1 of the break still to go
  breathing: boolean;
  motion: DialMotion;
  children: ReactNode;
}

// A break: the arc drains backwards while a soft disc breathes, 5 s in and 5 s out.
export function BreakDial({ left, breathing, motion, children }: BreakDialProps) {
  return (
    <div className="dial dial-break" data-motion={motion ?? undefined}>
      {breathing && <span className="dial-breath" aria-hidden="true" />}
      <svg className="dial-ring" viewBox="0 0 240 240" aria-hidden="true">
        <circle className="dial-track" cx="120" cy="120" r="104" />
        <circle className="dial-arc dial-draw" cx="120" cy="120" r="104" style={{ strokeDasharray: DIAL_C, strokeDashoffset: DIAL_C * (1 - left) }} />
      </svg>
      <div className="dial-center">{children}</div>
    </div>
  );
}

// Done: the arc sweeps shut from wherever it was, a check draws in the middle and the dial rings once.
export function DoneDial({ from }: { from: number }) {
  const style = { strokeDasharray: DIAL_C, "--dial-from": (DIAL_C * (1 - from)).toFixed(2) } as CSSProperties;
  return (
    <div className="dial dial-done" aria-hidden="true">
      <svg className="dial-ring" viewBox="0 0 240 240">
        <circle className="dial-track" cx="120" cy="120" r="104" />
        <circle className="dial-arc dial-close" cx="120" cy="120" r="104" style={style} />
      </svg>
      <span className="dial-tint" />
      <span className="dial-ripple" />
      <svg className="dial-check" viewBox="0 0 24 24">
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    </div>
  );
}

// Twelve sparks round the rim, flying out once when the summary's ring has drawn.
const SPARKS = Array.from({ length: 12 }, (_, index) => {
  const angle = (index / 12) * Math.PI * 2 - Math.PI / 2;
  return {
    left: `${(50 + (116 / 240) * 100 * Math.cos(angle)).toFixed(2)}%`,
    top: `${(50 + (116 / 240) * 100 * Math.sin(angle)).toFixed(2)}%`,
    "--dx": `${(22 * Math.cos(angle)).toFixed(1)}px`,
    "--dy": `${(22 * Math.sin(angle)).toFixed(1)}px`,
    animationDelay: `${(1.5 + (index % 3) * 0.06).toFixed(2)}s`,
  } as CSSProperties;
});

// All done: the dial redraws as the whole queue, a part per task in turn (amber where it ran over), then the sparks.
export function SummaryDial({ parts, children }: { parts: RingPart[]; children: ReactNode }) {
  return (
    <div className="dial dial-summary">
      <svg className="dial-ring" viewBox="0 0 240 240" aria-hidden="true">
        <circle className="dial-track" cx="120" cy="120" r="104" />
        {parts.map((part, index) => (
          <circle
            key={index}
            className="dial-part"
            data-over={part.over || undefined}
            cx="120"
            cy="120"
            r="104"
            style={{ strokeDasharray: `${part.length.toFixed(2)} ${DIAL_C.toFixed(2)}`, strokeDashoffset: -part.offset, animationDelay: `${(0.4 + index * 0.22).toFixed(2)}s` }}
          />
        ))}
      </svg>
      {SPARKS.map((style, index) => (
        <span key={index} className="dial-spark" style={style} aria-hidden="true" />
      ))}
      <div className="dial-center">{children}</div>
    </div>
  );
}

// Setup's ring beside "All done around": a part per to-do, sized by its time, easing as times change.
export function PlanRing({ parts }: { parts: RingPart[] }) {
  return (
    <svg className="plan-ring" viewBox="0 0 56 56" aria-hidden="true">
      <circle className="plan-ring-track" cx="28" cy="28" r="24" />
      {parts.map((part, index) => (
        <circle key={index} className="plan-ring-part" cx="28" cy="28" r="24" style={{ strokeDasharray: `${part.length.toFixed(2)} ${SETUP_C.toFixed(2)}`, strokeDashoffset: -part.offset }} />
      ))}
    </svg>
  );
}

// The folded strip's ring: the running task against its time, or the break draining.
export function MiniRing({ share }: { share: number }) {
  return (
    <svg className="mini-ring" width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
      <circle className="mini-ring-track" cx="18" cy="18" r="14" />
      <circle className="mini-ring-arc" cx="18" cy="18" r="14" style={{ strokeDasharray: MINI_C, strokeDashoffset: MINI_C * (1 - Math.min(1, Math.max(0, share))) }} />
    </svg>
  );
}

// The queue's icon, a dial with a quarter drawn: the sheet's button, and the strip's while nothing runs.
export function QueueIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" strokeWidth="4.5" aria-hidden="true">
      <circle cx="24" cy="24" r="17" stroke="var(--line-strong)" />
      <path d="M24 7a17 17 0 0 1 17 17" stroke="currentColor" strokeLinecap="round" />
    </svg>
  );
}

// Nothing running: four arcs round a ring, the first one drawing in.
export function StartRing() {
  return (
    <svg className="start-ring" viewBox="0 0 140 140" aria-hidden="true">
      <circle className="start-ring-track" cx="70" cy="70" r="58" />
      <circle className="start-ring-part" cx="70" cy="70" r="58" style={{ strokeDasharray: "76 364.4", strokeDashoffset: -96 }} />
      <circle className="start-ring-part" cx="70" cy="70" r="58" style={{ strokeDasharray: "22 364.4", strokeDashoffset: -180 }} />
      <circle className="start-ring-part" cx="70" cy="70" r="58" style={{ strokeDasharray: "48 364.4", strokeDashoffset: -210 }} />
      <circle className="start-ring-part start-ring-first" cx="70" cy="70" r="58" style={{ strokeDasharray: "48 364.4", strokeDashoffset: -40 }} />
    </svg>
  );
}
