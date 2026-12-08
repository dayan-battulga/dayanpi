// How often the browser's camera checks, so a laptop running it for hours stays cool: once a second while someone's there, every
// 3 s once nobody's been seen for 10 s, and every 2 s when the laptop struggles, is on a low battery, or someone has sat
// working for a minute with nothing changing. The tracker's rules cope with gaps that size: they count seconds, a gap
// only counts up to 5 s (the Pi's MAX_STEP_S), and a held sign survives the Pi's one frameless tick in between.

export const NORMAL_INTERVAL_MS = 1000;
export const IDLE_INTERVAL_MS = 3000;
export const BUSY_INTERVAL_MS = 2000;
export const IDLE_AFTER_MS = 10_000; // the Pi's AWAY_AFTER_S: the desk says away by then anyway
// A check is a bad one when it takes this long, or starts this much later than it was due.
export const SLOW_CHECK_MS = 600;
export const LATE_BY_MS = 250;
// Busy: at least half the checks were bad over a whole minute. Back to normal after a minute with fewer.
export const BUSY_WINDOW_MS = 60_000;
export const BUSY_SHARE = 0.5;
export const LOW_BATTERY = 0.2;
// Settled: every check for this long saw someone, and no phone or sign. Not while the seat's picture goes along, since
// that comes once a check and the room would see it slow down.
export const STEADY_AFTER_MS = 60_000;
export const STEADY_INTERVAL_MS = 2000;

export type PaceReason = "normal" | "idle" | "busy" | "battery" | "steady";

// What a check saw, for the pace: someone, and anything worth catching quickly (a phone that counts, or a sign).
export interface CheckSeen {
  person: boolean;
  stirring: boolean;
}

export interface Pace {
  intervalMs: number;
  reason: PaceReason;
}

const INTERVALS: Record<PaceReason, number> = { normal: NORMAL_INTERVAL_MS, idle: IDLE_INTERVAL_MS, busy: BUSY_INTERVAL_MS, battery: BUSY_INTERVAL_MS, steady: STEADY_INTERVAL_MS };

export class CheckPacer {
  private lastSeenAt: number;
  private lastStirAt: number; // the last check that missed the person, or saw a phone or a sign
  private sendingPicture = false;
  private lastStartAt: number | null = null;
  private dueGapMs = NORMAL_INTERVAL_MS;
  private windowStart: number;
  private checks = 0;
  private bad = 0;
  private busy = false;
  private lowBattery = false;

  constructor(now: number) {
    this.lastSeenAt = now;
    this.lastStirAt = now;
    this.windowStart = now;
  }

  // After every check: when it started, how long it took, and what it saw.
  record(startedAt: number, ms: number, seen: CheckSeen): void {
    const late = this.lastStartAt !== null && startedAt - this.lastStartAt > this.dueGapMs + LATE_BY_MS;
    this.lastStartAt = startedAt;
    this.lastSeenAt = seen.person ? startedAt : this.lastSeenAt;
    this.lastStirAt = seen.person && !seen.stirring ? this.lastStirAt : startedAt;
    this.checks += 1;
    this.bad += late || ms > SLOW_CHECK_MS ? 1 : 0;
    if (startedAt - this.windowStart >= BUSY_WINDOW_MS) {
      this.busy = this.bad / this.checks >= BUSY_SHARE;
      this.windowStart = startedAt;
      this.checks = 0;
      this.bad = 0;
    }
  }

  // Low and not plugged in. The page reads the battery, since a worker can't.
  setLowBattery(low: boolean): void {
    this.lowBattery = low;
  }

  // Whether the Pi wants the seat's picture with each check (its last answer's send_picture).
  setSendingPicture(sending: boolean): void {
    this.sendingPicture = sending;
  }

  // The wait before the next check, counted from this one's start.
  pace(now: number): Pace {
    const settled = !this.sendingPicture && now - this.lastStirAt >= STEADY_AFTER_MS;
    const reason: PaceReason = now - this.lastSeenAt >= IDLE_AFTER_MS ? "idle" : this.lowBattery ? "battery" : this.busy ? "busy" : settled ? "steady" : "normal";
    this.dueGapMs = INTERVALS[reason];
    const pace = { intervalMs: INTERVALS[reason], reason };
    return pace;
  }
}

// Each check waits findIntervalMs() (asked after the one before), counted from that one's start, and never two at
// once, like the Pi's LoopThread: a slow check pushes the next one back. Returns the stop.
export function startLoop(runCheck: () => Promise<void>, findIntervalMs: () => number): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const step = async () => {
    const started = performance.now();
    await runCheck();
    if (!stopped) {
      timer = setTimeout(step, Math.max(0, findIntervalMs() - (performance.now() - started)));
    }
  };
  void step();
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
  };
  return stop;
}
