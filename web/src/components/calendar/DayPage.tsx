import { X } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { Dialog } from "radix-ui";
import { Fragment, useState } from "react";
import { toPercent } from "@/components/apps/AppsCard";
import { GoalRing, formatGoalProgress } from "@/components/shared/GoalRing";
import { useFetched } from "@/hooks/useFetched";
import { formatDayLabel } from "@/lib/calendar";
import { formatDuration } from "@/lib/format";
import { SPRINGS } from "@/lib/motion";
import { readInitial } from "@/lib/room";
import type { DayPageReply, StudiedWith } from "@/lib/types";

const TODAY_REFRESH_S = 60;
const TOP_APPS = 5; // the rest fold into "+N more"
const APP_MIN_S = 60; // apps under a minute are left out
const ROW_HIDDEN = { opacity: 0 };
const ROW_SHOWN = { opacity: 1 };
const TOTALS = [
  { key: "focus_seconds", label: "focused" },
  { key: "phone_seconds", label: "phone" },
  { key: "away_seconds", label: "away" },
] as const;

function DayTotals({ page }: { page: DayPageReply }) {
  return (
    <p className="day-totals">
      {TOTALS.map((total, index) => (
        <Fragment key={total.key}>
          {index > 0 && " · "}
          <span>{formatDuration(page[total.key])}</span> {total.label}
        </Fragment>
      ))}
    </p>
  );
}

// DayPopup's goal box: the ring, then "Goal reached" or how far along it got.
function DayGoalBox({ goalMinutes, focusSeconds }: { goalMinutes: number; focusSeconds: number }) {
  const focusMinutes = Math.round(focusSeconds / 60); // whole minutes, like the calendar's
  const progress = formatGoalProgress(focusMinutes * 60, goalMinutes);
  const reached = focusMinutes >= goalMinutes;
  return (
    <div className="day-goal">
      <GoalRing seconds={focusMinutes * 60} goalMinutes={goalMinutes} size="large" />
      <div>
        <p className="day-goal-title">{reached ? "Goal reached" : progress}</p>
        <p className="day-goal-sub">{reached ? progress : `${formatDuration((goalMinutes - focusMinutes) * 60)} to go`}</p>
      </div>
    </div>
  );
}

// Everyone you were focused at the same time as, each in a ring of their lamp color, with the minutes you overlapped.
function DayStudiedWith({ people }: { people: StudiedWith[] }) {
  return (
    people.length > 0 && (
      <>
        <h3 className="day-label">Studied with</h3>
        <ul className="day-mates">
          {people.map((person) => (
            <li key={person.username} data-lamp={person.lamp}>
              <span className="day-mate-face" aria-hidden="true">
                {readInitial(person.name)}
              </span>
              {person.name} <span className="day-time">{formatDuration(person.minutes * 60)}</span>
            </li>
          ))}
        </ul>
      </>
    )
  );
}

// One row per app like Done above it, each with its share of the top app as a thin bar, a browser's YouTube part first.
// The top five show; the rest open in place under them.
function DayApps({ apps }: { apps: DayPageReply["apps"] }) {
  const [open, setOpen] = useState(false);
  const counted = apps.filter((app) => app.seconds >= APP_MIN_S);
  const longest = Math.max(0, ...counted.map((app) => app.seconds));
  const shown = open ? counted : counted.slice(0, TOP_APPS);
  return (
    counted.length > 0 && (
      <>
        <h3 className="day-label day-label-apps">Apps</h3>
        <ul className="day-apps">
          <AnimatePresence mode="popLayout" initial={false}>
            {shown.map((app) => (
              <m.li key={app.app} layout="position" initial={ROW_HIDDEN} animate={ROW_SHOWN} exit={ROW_HIDDEN} transition={SPRINGS.layout}>
                <div className="app-line">
                  <span className="app-name">{app.app}</span>
                  <span className="app-time">{formatDuration(app.seconds)}</span>
                </div>
                <div className="app-track" aria-hidden="true">
                  <span className="app-bar" style={{ width: toPercent(app.seconds, longest) }}>
                    {app.youtube_seconds > 0 && <span className="app-bar-youtube" style={{ width: toPercent(app.youtube_seconds, app.seconds) }} />}
                  </span>
                </div>
              </m.li>
            ))}
          </AnimatePresence>
        </ul>
        {counted.length > TOP_APPS && (
          <m.button type="button" layout="position" transition={SPRINGS.layout} className="day-more" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Show less" : `+${counted.length - TOP_APPS} more`}
          </m.button>
        )}
      </>
    )
  );
}

function DayParts({ page }: { page: DayPageReply }) {
  return (
    <>
      {page.logged ? <DayTotals page={page} /> : <p className="day-note">Nothing was logged on this day.</p>}
      {page.paused_seconds > 0 && <p className="day-note">{`Mac tracking was paused for ${formatDuration(page.paused_seconds)}, so that time isn't counted.`}</p>}
      {page.goal_minutes != null && <DayGoalBox goalMinutes={page.goal_minutes} focusSeconds={page.focus_seconds} />}
      <DayStudiedWith people={page.studied_with ?? []} />
      {page.todos.length > 0 && (
        <>
          <h3 className="day-label">Done</h3>
          <ul className="day-todos">
            {page.todos.map((todo, index) => (
              <li key={index}>
                <span>{todo.text}</span>
                <span className="day-time">{formatDuration(todo.seconds)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <DayApps apps={page.apps} />
    </>
  );
}

interface DayPageProps {
  day: string; // YYYY-MM-DD
  isToday: boolean; // built live, so it refreshes every minute
  now: number;
}

// What goes in the day dialog: the day's numbers from /api/days/<day>, laid out like the mockup's.
export function DayPage({ day, isToday, now }: DayPageProps) {
  const page = useFetched<DayPageReply>(day, `/api/days/${day}`, isToday ? Math.floor(now / TODAY_REFRESH_S) : 0);

  return (
    <>
      <div className="day-head">
        <Dialog.Title className="day-title">{formatDayLabel(day, { weekday: "long", month: "long", day: "numeric" })}</Dialog.Title>
        <Dialog.Close className="day-close" aria-label="Close">
          <X size={18} strokeWidth={1.8} aria-hidden="true" />
        </Dialog.Close>
      </div>
      <div aria-live="polite">
        {page?.key !== day ? (
          <p className="day-note">Loading…</p>
        ) : page.body == null ? (
          <p className="day-note">No page for this day.</p>
        ) : (
          <DayParts page={page.body} />
        )}
      </div>
    </>
  );
}
