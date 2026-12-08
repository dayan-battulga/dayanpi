import { ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { formatCompactMinutes } from "@/lib/calendar";
import { BREAK_OPTIONS, PLAN_OPTIONS, formatPlanField, readPlanText } from "@/lib/focusQueue";

interface TimeMenuProps {
  minutes: number;
  options: number[];
  label: (minutes: number) => string;
  trigger: ReactNode; // a DropdownMenu.Trigger
  onPick: (minutes: number) => void;
}

// The scrolling list of times (FocusQ.dc.html's setup dropdown), with a check on the one that's set. Radix, so arrows, Enter
// and Esc work, and a click anywhere else closes it.
function TimeMenu({ minutes, options, label, trigger, onPick }: TimeMenuProps) {
  return (
    <DropdownMenu.Root>
      {trigger}
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="priority-menu time-menu">
          <DropdownMenu.RadioGroup value={String(minutes)} onValueChange={(value) => onPick(Number(value))}>
            {options.map((option) => (
              <DropdownMenu.RadioItem key={option} value={String(option)} className="priority-item time-item">
                {label(option)}
                <DropdownMenu.ItemIndicator className="priority-check" aria-hidden="true">
                  ✓
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

// SPEC's pop, when a time gets saved (never on mount, never with reduced motion): el.animate(), since a CSS animation on
// data-set would also play for every field that already had a time.
const POP = [{ transform: "scale(0.6)", opacity: 0.4 }, { transform: "scale(1.08)", opacity: 1, offset: 0.6 }, { transform: "none", opacity: 1 }];
const POP_OPTIONS = { duration: 450, easing: "cubic-bezier(0.16, 1, 0.3, 1)" };

function usePopOnSet(set: boolean) {
  const box = useRef<HTMLSpanElement>(null);
  const before = useRef(set);
  useEffect(() => {
    if (set && !before.current && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      box.current?.animate?.(POP, POP_OPTIONS);
    }
    before.current = set;
  }, [set]);
  return box;
}

interface TimeFieldProps {
  name: string; // the to-do's, for the field's label
  minutes: number; // saved; 0 while it has none
  onDraft?: (minutes: number | null | undefined) => void; // what's typed so far (null: not a time yet), undefined once saved
  onSave: (minutes: number) => void; // 0 takes the time off
}

// A to-do's planned time: type "0:30" (or "30"), or pick from the list. Saved when you leave the field or press Enter;
// what you type counts for Start before that (onDraft). Ringed in teal while it has no time.
export function TimeField({ name, minutes, onDraft = () => undefined, onSave }: TimeFieldProps) {
  const [typed, setTyped] = useState<string | null>(null);
  const finish = () => {
    if (typed != null) {
      const plan = typed.trim() === "" ? 0 : readPlanText(typed);
      if (plan != null && plan !== minutes) {
        onSave(plan);
      }
      setTyped(null);
      onDraft(undefined);
    }
  };
  const type = (text: string) => {
    setTyped(text);
    onDraft(text.trim() === "" ? null : readPlanText(text));
  };
  const leaveOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.currentTarget.blur();
    } else if (event.key === "Escape" && typed != null) {
      setTyped(null);
      onDraft(undefined);
    }
  };
  const pick = (plan: number) => {
    setTyped(null);
    onDraft(undefined);
    onSave(plan);
  };
  const shown = typed ?? formatPlanField(minutes);
  const set = (typed == null ? minutes : (readPlanText(typed) ?? 0)) > 0;
  const box = usePopOnSet(minutes > 0);
  return (
    <span className="time-field" data-set={set || undefined} ref={box}>
      <input
        className="time-field-input"
        type="text"
        inputMode="numeric"
        value={shown}
        placeholder="0:00"
        aria-label={`Time for ${name}, hours and minutes`}
        onChange={(event) => type(event.target.value)}
        onBlur={finish}
        onKeyDown={leaveOnEnter}
      />
      <TimeMenu
        minutes={minutes}
        options={PLAN_OPTIONS}
        label={formatCompactMinutes}
        onPick={pick}
        trigger={
          <DropdownMenu.Trigger className="time-field-menu" aria-label={`Pick a time for ${name}`}>
            <ChevronDown size={11} strokeWidth={2.2} aria-hidden="true" />
          </DropdownMenu.Trigger>
        }
      />
    </span>
  );
}

interface PlanPillProps {
  name: string;
  minutes: number;
  onPick: (minutes: number) => void;
  text?: string; // in place of "30m": the dial's "of 30m" or "+03:31 over"
  className?: string; // on top of .plan-pill: the dial's, Up next's
}

// A to-do's planned time as a small pill ("30m ▾"), which opens the same list: under the dial's stopwatch, and beside
// each task up next.
export function PlanPill({ name, minutes, onPick, text, className = "" }: PlanPillProps) {
  return (
    <TimeMenu
      minutes={minutes}
      options={PLAN_OPTIONS}
      label={formatCompactMinutes}
      onPick={onPick}
      trigger={
        <DropdownMenu.Trigger
          className={`plan-pill ${className}`}
          data-set={minutes > 0 || undefined}
          aria-label={`Planned time for ${name}: ${minutes > 0 ? formatCompactMinutes(minutes) : "none"}`}
        >
          {text ?? (minutes > 0 ? formatCompactMinutes(minutes) : "Set time")}
          <ChevronDown size={11} strokeWidth={2.2} aria-hidden="true" />
        </DropdownMenu.Trigger>
      }
    />
  );
}

const describeBreak = (minutes: number) => (minutes > 0 ? `${minutes}m break` : "no break");

// The dashed break between two tasks (FocusQ.dc.html's setup and Up next): a rounded "5m break ▾" that picks its length.
export function BreakPill({ before, minutes, onPick }: { before: string; minutes: number; onPick: (minutes: number) => void }) {
  return (
    <span className="break-line">
      <TimeMenu
        minutes={minutes}
        options={BREAK_OPTIONS}
        label={(option) => (option > 0 ? `${option}m` : "No break")}
        onPick={onPick}
        trigger={
          <DropdownMenu.Trigger className="break-pill" aria-label={`Break before ${before}: ${describeBreak(minutes)}`}>
            {describeBreak(minutes)}
            <ChevronDown size={11} strokeWidth={2.2} aria-hidden="true" />
          </DropdownMenu.Trigger>
        }
      />
    </span>
  );
}
