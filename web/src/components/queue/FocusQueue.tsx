import { Check, ChevronDown } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type CSSProperties } from "react";
import { BreakPill, PlanPill, TimeField } from "@/components/queue/TimeField";
import { Confetti } from "@/components/todo/AllDone";
import type { QueueControl } from "@/hooks/useFocusQueue";
import { formatClock, formatDuration, formatTimeOfDay } from "@/lib/format";
import { describeOver, formatMinutes, planQueue, readBreak, readPlan, summarizeQueue, type QueuePlan } from "@/lib/focusQueue";
import type { FocusQueue, TodoItem } from "@/lib/types";

// The empty state's stopwatch (Setup.dc.html), and the folded strip's while nothing runs.
export function QueueIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
      <circle cx="24" cy="26" r="16" stroke="var(--line-strong)" />
      <path d="M24 10a16 16 0 0 1 16 16" stroke="currentColor" />
      <path d="M24 26v-8M20 5h8" stroke="currentColor" />
    </svg>
  );
}

// What a time field holds while you type, before it's saved, so Start can count it (TimeField's onDraft).
function useTimeDrafts() {
  const [drafts, setDrafts] = useState<Record<string, number | null>>({});
  const draft = (id: string) => (minutes: number | null | undefined) =>
    setDrafts((current) => {
      const { [id]: _dropped, ...rest } = current;
      return minutes === undefined ? rest : { ...rest, [id]: minutes };
    });
  const planOf = (item: TodoItem) => (item.id in drafts ? (drafts[item.id] ?? 0) : readPlan(item));
  return { draft, planOf };
}

const dot = (item: { priority?: string }) => <span className="priority-dot queue-dot" data-priority={item.priority ?? "none"} aria-hidden="true" />;
const countTasks = (count: number) => `${count} ${count === 1 ? "task" : "tasks"}`;

// Nothing running yet: what the queue does, and the way into setting it up.
function QueueStart({ count, onBegin }: { count: number; onBegin: () => void }) {
  return (
    <div className="queue-start">
      <span className="queue-start-icon">
        <QueueIcon size={48} />
      </span>
      <p className="queue-start-title">Work through your list</p>
      <p className="queue-start-text">One task at a time, in your notepad’s order, with a stopwatch for each.</p>
      <button type="button" className="button button-ink button-block" disabled={count === 0} onClick={onBegin}>
        Start focus queue
      </button>
      <p className="queue-start-count">{count > 0 ? `${count} ${count === 1 ? "to-do" : "to-dos"} on your notepad` : "Add a to-do to your notepad first"}</p>
    </div>
  );
}

interface QueueSetupProps {
  order: TodoItem[];
  control: QueueControl;
  now: number;
  onCancel: () => void;
  onStarted: () => void;
}

// Step one (Setup.dc.html): a time for every to-do, typed or picked, with a break pill between each two. Start unlocks
// once they all have one.
function QueueSetup({ order, control, now, onCancel, onStarted }: QueueSetupProps) {
  const { draft, planOf } = useTimeDrafts();
  const missing = order.filter((item) => planOf(item) === 0).length;
  const ready = order.length > 0 && missing === 0;
  const minutes = order.reduce((sum, item, index) => sum + planOf(item) + (index > 0 ? readBreak(item) : 0), 0);
  const start = async () => {
    if (await control.act({ action: "start", id: order[0].id })) {
      onStarted();
    }
  };
  return (
    <>
      <div className="queue-sub">
        <span>How long will each one take? Type it, or pick from the list.</span>
        <span className="queue-sub-count" data-ready={ready || undefined}>
          {order.length - missing} of {order.length} set
        </span>
      </div>
      <ol className="queue-setup" aria-label="Your queue">
        {order.map((item, index) => (
          <Fragment key={item.id}>
            {index > 0 && (
              <li className="queue-break-row">
                <BreakPill before={item.text} minutes={readBreak(item)} onPick={(picked) => control.setTimes(item.id, { break_minutes: picked })} />
              </li>
            )}
            <li className="queue-row">
              <span className="queue-n">{index + 1}</span>
              {dot(item)}
              <span className="queue-name">{item.text}</span>
              <TimeField name={item.text} minutes={readPlan(item)} onDraft={draft(item.id)} onSave={(picked) => control.setTimes(item.id, { plan_minutes: picked })} />
            </li>
          </Fragment>
        ))}
      </ol>
      <div className="queue-end" data-ready={ready || undefined}>
        <span className="queue-end-label">{ready ? `All done around · ${formatMinutes(minutes)} with breaks` : "All done around"}</span>
        <span className="queue-end-time">{ready ? formatTimeOfDay(now + minutes * 60) : "--:--"}</span>
      </div>
      <button type="button" className="button button-ink button-block queue-go" disabled={!ready} onClick={() => void start()}>
        {ready ? "Start focus queue" : `Set ${missing} more ${missing === 1 ? "time" : "times"} to start`}
      </button>
      <button type="button" className="queue-quiet" onClick={onCancel}>
        Not now
      </button>
    </>
  );
}

interface NextListProps {
  rest: TodoItem[];
  onBreak: boolean; // the first one's break is the one running, so it isn't drawn
  control: QueueControl;
}

// What's next (FocusQ.dc.html): only the next task, until a click opens everything left with its times and breaks to
// change. A click anywhere else, or Esc, closes it again.
function NextList({ rest, onBreak, control }: NextListProps) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // A time's menu sits in a portal, outside the box, and picking from it mustn't close the list.
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Element;
      if (!box.current?.contains(target) && target.closest("[data-radix-popper-content-wrapper]") == null) {
        setOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && document.querySelector("[data-radix-popper-content-wrapper]") == null) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener("pointerdown", closeOutside);
      document.addEventListener("keydown", closeOnEscape);
    }
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);
  const [next, ...later] = rest;
  const minutesLeft = rest.reduce((sum, item, index) => sum + readPlan(item) + (index === 0 && onBreak ? 0 : readBreak(item)), 0);
  return (
    <>
      <p className="queue-next-label">Next</p>
      <div className="queue-next" ref={box} data-open={open || undefined}>
        {open ? (
          <>
            <ol className="queue-rest" aria-label="Everything left">
              {rest.map((item, index) => (
                <Fragment key={item.id}>
                  {!(index === 0 && onBreak) && (
                    <li className="queue-break-row">
                      <BreakPill before={item.text} minutes={readBreak(item)} onPick={(picked) => control.setTimes(item.id, { break_minutes: picked })} />
                    </li>
                  )}
                  <li className="queue-row" data-next={index === 0 || undefined}>
                    <span className="queue-n">{index + 1}</span>
                    {dot(item)}
                    <span className="queue-name">{item.text}</span>
                    <TimeField name={item.text} minutes={readPlan(item)} onSave={(picked) => control.setTimes(item.id, { plan_minutes: picked })} />
                  </li>
                </Fragment>
              ))}
            </ol>
            <p className="queue-rest-foot">{formatMinutes(minutesLeft)} left after this, breaks included · click anywhere to close</p>
          </>
        ) : (
          <button type="button" className="queue-next-button" aria-expanded="false" aria-label={`Next: ${next.text}. Show everything left`} onClick={() => setOpen(true)}>
            <span className="queue-next-name">
              {dot(next)}
              {next.text}
            </span>
            <span className="queue-next-plan" data-set={readPlan(next) > 0 || undefined}>
              {readPlan(next) > 0 ? formatMinutes(readPlan(next)) : "Set time"}
              <ChevronDown size={12} strokeWidth={2} aria-hidden="true" />
            </span>
          </button>
        )}
      </div>
      {!open && <p className="queue-later">{later.length > 0 ? `then ${later.length} more · click to see them all` : "last one on your list"}</p>}
    </>
  );
}

// "All done around", in teal while it holds and amber once you've run over, with what it leaves out.
function QueueEnd({ plan, now }: { plan: QueuePlan; now: number }) {
  const left = plan.rest.length + (plan.running == null ? 0 : 1);
  const untimed = plan.untimed > 0 ? ` · +${plan.untimed} without a time` : "";
  return (
    <div className="queue-end" data-ready="" data-slip={plan.slipMinutes > 0 || undefined}>
      <span>
        <span className="queue-end-label">All done around</span>
        <span className="queue-end-note">{plan.slipMinutes > 0 ? `+${formatMinutes(plan.slipMinutes)} from running over` : `${countTasks(left)} left`}{untimed}</span>
      </span>
      <span className="queue-end-time">{formatTimeOfDay(plan.endsAt ?? now)}</span>
    </div>
  );
}

interface QueueRunningProps {
  queue: FocusQueue;
  plan: QueuePlan;
  control: QueueControl;
  now: number;
}

// Step two (FocusQ.dc.html): the task on the stopwatch against its time, or the break between two, then what's next.
function QueueRunning({ queue, plan, control, now }: QueueRunningProps) {
  const { draft, planOf } = useTimeDrafts();
  const { running, rest } = plan;
  const next = rest.length > 0 ? rest[0] : null;
  const onBreak = queue.phase === "break";
  const elapsed = control.elapsed;
  const planS = (onBreak ? (next == null ? 0 : readBreak(next)) : running == null ? 0 : readPlan(running)) * 60;
  const over = planS > 0 ? Math.max(0, elapsed - planS) : 0;
  const scale = Math.max(planS, elapsed, 1);
  const barStyle = { "--plan-share": planS > 0 ? planS / scale : 1, "--plan-fill": planS > 0 ? Math.min(elapsed, planS) / planS : 0 } as CSSProperties;
  const done = queue.finished.length;
  let planLabel = "no time set";
  if (onBreak) {
    planLabel = planS > 0 ? `of a ${formatMinutes(planS / 60)} break` : "no break planned";
  } else if (planS > 0) {
    planLabel = `of ${formatMinutes(planS / 60)} planned`;
  }
  const startNext = () => {
    if (next != null) {
      void control.act({ action: "start", id: next.id });
    }
  };
  return (
    <>
      <p className="queue-sub">{done > 0 ? `${done} done` : "Nothing done yet"}{queue.started_at == null ? "" : ` · started ${formatTimeOfDay(queue.started_at)}`}</p>
      <div className="queue-now" data-break={onBreak || undefined}>
        {onBreak ? (
          <>
            <span className="queue-label">Break</span>
            <p className="queue-task">Stretch, get water</p>
          </>
        ) : (
          <>
            <div className="queue-now-head">
              <span className="queue-label">
                {running != null && dot(running)}
                Working on
              </span>
              {running != null && <PlanPill name={running.text} minutes={readPlan(running)} onPick={(picked) => control.setTimes(running.id, { plan_minutes: picked })} />}
            </div>
            <p className="queue-task">{running?.text ?? "Finishing up"}</p>
          </>
        )}
        <p className="queue-clock" role="timer" aria-label={formatClock(elapsed)} data-over={over > 0 || undefined} data-paused={queue.paused || undefined}>
          {formatClock(elapsed)}
        </p>
        <div className="queue-clock-foot">
          <span>{queue.paused ? `Paused · ${planLabel}` : planLabel}</span>
          {over > 0 && <span className="queue-over">+{formatClock(over)} over</span>}
        </div>
      </div>
      <div className="queue-bar" role="img" aria-label="Time spent against the time you planned" style={barStyle} data-over={over > 0 || undefined}>
        <span className="queue-bar-plan">
          <span className="queue-bar-fill" />
        </span>
        {over > 0 && <span className="queue-bar-over" />}
      </div>
      <QueueEnd plan={plan} now={now} />
      {onBreak && next != null && readPlan(next) === 0 && (
        <div className="queue-ask">
          <span>How long will “{next.text}” take?</span>
          <TimeField name={next.text} minutes={0} onDraft={draft(next.id)} onSave={(picked) => control.setTimes(next.id, { plan_minutes: picked })} />
        </div>
      )}
      <div className="queue-actions">
        {!onBreak && (
          <>
            <button type="button" className="button button-ink" onClick={() => void control.act({ action: "done", next: next?.id ?? null })}>
              <Check size={15} strokeWidth={2.4} aria-hidden="true" />
              Done
            </button>
            <button type="button" className="button button-line" onClick={() => void control.act({ action: queue.paused ? "resume" : "pause" })}>
              {queue.paused ? "Resume" : "Pause"}
            </button>
          </>
        )}
        {onBreak && next != null && (
          <button type="button" className="button button-ink" disabled={planOf(next) === 0} onClick={startNext}>
            Start next
          </button>
        )}
        {onBreak && next == null && (
          <button type="button" className="button button-ink" onClick={() => void control.act({ action: "end" })}>
            {done > 0 ? "See your summary" : "Close the queue"}
          </button>
        )}
      </div>
      {next != null && <NextList key={queue.task_id ?? "break"} rest={rest} onBreak={onBreak} control={control} />}
      {next != null && (
        <button type="button" className="queue-quiet" onClick={() => void control.act({ action: "end" })}>
          End the queue
        </button>
      )}
    </>
  );
}

// Step three (Summary.dc.html): the queue's time, planned against spent for each task, and the breaks.
function QueueSummary({ queue, onNew, onClose }: { queue: FocusQueue; onNew: () => void; onClose: () => void }) {
  const summary = summarizeQueue(queue);
  const longest = Math.max(1, ...queue.finished.map((entry) => Math.max(entry.spent_s, entry.plan_minutes * 60)));
  return (
    <>
      <Confetti className="queue-confetti" />
      <p className="queue-sub">{queue.ended_at == null ? "Finished" : `Finished ${formatTimeOfDay(queue.ended_at)}`}</p>
      <div className="queue-done">
        <span className="queue-done-mark">
          <Check size={26} strokeWidth={2.4} aria-hidden="true" />
        </span>
        <p className="queue-done-title">All done</p>
        <p className="queue-done-sub">{countTasks(summary.count)}, start to finish</p>
        <p className="queue-done-total">{formatClock(summary.focusS)}</p>
        <p className="queue-done-sub">focused on this queue</p>
      </div>
      <dl className="queue-stats">
        <div>
          <dt>Planned</dt>
          <dd>{formatDuration(summary.plannedS)}</dd>
        </div>
        <div>
          <dt>{summary.overS < 0 ? "Under" : "Over"}</dt>
          <dd data-over={summary.overS >= 60 || undefined}>{describeOver(summary.overS)}</dd>
        </div>
        <div>
          <dt>Breaks</dt>
          <dd>{formatDuration(summary.breakS)}</dd>
        </div>
      </dl>
      <ul className="queue-report" aria-label="Each task">
        {queue.finished.map((entry) => {
          const overS = entry.spent_s - entry.plan_minutes * 60;
          const style = { "--spent-share": entry.spent_s / longest, "--plan-share": (entry.plan_minutes * 60) / longest } as CSSProperties;
          return (
            <li key={entry.id} className="queue-report-row" style={style} data-over={overS >= 60 || undefined}>
              <span className="queue-report-top">
                <span className="queue-report-name">
                  {dot(entry)}
                  {entry.text}
                </span>
                <span className="queue-report-time">
                  <span className="queue-report-delta">{describeOver(overS)}</span>
                  <span>{formatMinutes(Math.round(entry.spent_s / 60))}</span>
                </span>
              </span>
              <span className="queue-report-bar" aria-hidden="true">
                <span className="queue-report-fill" />
                <span className="queue-report-mark" />
              </span>
            </li>
          );
        })}
      </ul>
      <p className="queue-note">The tick on each bar is the time you planned.</p>
      <div className="queue-actions queue-actions-even">
        <button type="button" className="button button-ink" onClick={onNew}>
          New queue
        </button>
        <button type="button" className="button button-line" onClick={onClose}>
          Close
        </button>
      </div>
    </>
  );
}

interface QueueContentsProps {
  control: QueueControl;
  order: TodoItem[]; // the notepad's order (lib/focusQueue listQueueOrder)
  now: number;
}

// The focus queue, whichever step it's at: the way in, setting the times, running, and the summary.
export function QueueContents({ control, order, now }: QueueContentsProps) {
  const { queue } = control;
  const [settingUp, setSettingUp] = useState(false);
  const plan = planQueue(queue, order, control.elapsed, now);
  const close = async () => {
    await control.act({ action: "close" });
  };
  let view = <QueueStart count={order.length} onBegin={() => setSettingUp(true)} />;
  if (queue.phase === "task" || queue.phase === "break") {
    view = <QueueRunning queue={queue} plan={plan} control={control} now={now} />;
  } else if (queue.phase === "done") {
    view = <QueueSummary queue={queue} onNew={() => void close().then(() => setSettingUp(true))} onClose={() => void close()} />;
  } else if (settingUp) {
    view = <QueueSetup order={order} control={control} now={now} onCancel={() => setSettingUp(false)} onStarted={() => setSettingUp(false)} />;
  }
  return (
    <div className="queue" data-phase={queue.phase}>
      {view}
    </div>
  );
}

// The folded strip's FocusQ button: a little ring filling against the running task's time (amber once over), and how
// far in it is.
export function QueueStripButton({ control, order, onOpen }: { control: QueueControl; order: TodoItem[]; onOpen: () => void }) {
  const { queue, elapsed } = control;
  const running = queue.phase === "task" ? order.find((item) => item.id === queue.task_id) : undefined;
  const planS = running == null ? 0 : readPlan(running) * 60;
  const over = planS > 0 && elapsed > planS;
  const circle = 2 * Math.PI * 14;
  let label = "FocusQ";
  let name = "Open the focus queue";
  if (running != null) {
    label = over ? `+${Math.ceil((elapsed - planS) / 60)}m` : `${Math.floor(elapsed / 60)}m`;
    name = `Open the focus queue: ${formatClock(elapsed)} on ${running.text}`;
  } else if (queue.phase === "break") {
    label = "Break";
    name = "Open the focus queue: on a break";
  } else if (queue.phase === "done") {
    label = "Done";
    name = "Open the focus queue: all done";
  }
  return (
    <button type="button" className="strip-app" aria-label={name} onClick={onOpen} data-over={over || undefined} data-running={queue.phase === "task" || undefined}>
      <span className="strip-app-icon">
        {running != null ? (
          <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true" className="strip-ring">
            <circle cx="18" cy="18" r="14" fill="none" stroke="var(--line-strong)" strokeWidth="3" />
            <circle
              cx="18"
              cy="18"
              r="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={`${(circle * Math.min(1, planS > 0 ? elapsed / planS : 0)).toFixed(1)} ${circle.toFixed(1)}`}
            />
          </svg>
        ) : (
          <QueueIcon size={26} />
        )}
      </span>
      <span className="strip-app-label">{label}</span>
    </button>
  );
}
