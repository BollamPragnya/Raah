"use client";
import { CalendarDays, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { addDays, addMonths, displayDate, inRange, longDate, monthIndex, MONTHS, monthGrid, msUntilNextIndiaMidnight, parseYmd, sortDates, todayInIndia, WEEKDAYS, weekdayOf } from "@/lib/calendar-dates";

interface Props {
  label: string;
  hint?: string;
  /** Dates as YYYY-MM-DD, exactly as saved. Anything that is not a real date is kept and shown, so it can be removed. */
  value: string[];
  onChange: (dates: string[]) => void;
  error?: string;
  /**
   * Only today and later days can be chosen, counting today in Asia/Kolkata. Earlier days are shown faded and cannot be
   * chosen by mouse, keyboard or screen reader. Dates already in `value` are never removed: they stay as chips.
   */
  futureOnly?: boolean;
}

const FIELD = "admin-form-control flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-left text-sm text-foreground transition hover:border-primary/40 focus:border-primary focus:outline-none focus:ring-4 focus:ring-sky/15";
const NAV = "flex size-8 items-center justify-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-muted";
const WIDTH = 320;

const count = (n: number) => (n === 0 ? "No dates selected" : n === 1 ? "1 date selected" : `${n} dates selected`);
const monthOf = (date: string) => {
  const d = parseYmd(date)!;
  return { year: d.year, month: d.month };
};

/**
 * Chooses several calendar dates. The calendar opens in a layer of its own, placed beside the field, so a card or a
 * scrolling container can never clip it. The selection is a list of YYYY-MM-DD text, shown as removable DD MMM YYYY chips.
 */
export function MultiDatePicker({ label, hint, value, onChange, error, futureOnly }: Props) {
  const uid = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(false);
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState(() => todayInIndia());
  const [notice, setNotice] = useState("");
  const [box, setBox] = useState<CSSProperties>();
  const [today, setToday] = useState(() => todayInIndia());
  const past = (date: string) => !!futureOnly && date < today;
  // The day the keyboard is on can never be a past one, even if the day rolled over while the calendar was open.
  const active = past(focus) ? today : focus;
  const view = monthOf(active);
  const selected = new Set(value);
  const todayMonth = monthOf(today);
  const canGoBack = (months: number) => !futureOnly || monthIndex(view.year, view.month) - months >= monthIndex(todayMonth.year, todayMonth.month);

  // "Today" is Asia/Kolkata's, and follows the clock: it changes at that midnight, and when a sleeping tab wakes up.
  useEffect(() => {
    const refresh = () => setToday(todayInIndia());
    const timer = setTimeout(refresh, msUntilNextIndiaMidnight() + 250);
    const awake = () => document.visibilityState === "visible" && refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", awake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", awake);
    };
  }, [today]);

  function show() {
    const latest = [...value].filter(inRange).sort().at(-1) ?? today;
    const start = past(latest) ? today : latest;
    setFocus(start);
    setNotice("");
    moveFocus.current = true;
    setOpen(true);
  }
  function hide(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) trigger.current?.focus();
  }

  // Beside the field, kept inside the window: above it when there is no room below, and across the width on a phone.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const field = trigger.current?.getBoundingClientRect();
      if (!field) return;
      const { innerWidth: vw, innerHeight: vh } = window;
      const width = Math.min(WIDTH, vw - 16);
      const height = popup.current?.offsetHeight ?? 380;
      const room = { below: vh - field.bottom - 8, above: field.top - 8 };
      const flip = room.below < height && room.above > room.below;
      const top = flip ? Math.max(8, field.top - height - 4) : Math.max(8, Math.min(field.bottom + 4, vh - height - 8));
      setBox({ position: "fixed", top, left: Math.max(8, Math.min(field.left, vw - width - 8)), width, maxHeight: vh - 16 });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, active]);

  // Click outside closes it. Focus follows the arrow keys and goes to the day when the calendar opens.
  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!popup.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [open]);
  // The calendar is hidden for its first frame, until it has been placed, and a hidden day cannot take focus: so this keeps
  // trying after each render and only stops once the day really has it.
  useEffect(() => {
    if (!open || !moveFocus.current) return;
    const day = popup.current?.querySelector<HTMLElement>("[data-day][tabindex='0']");
    day?.focus();
    if (day && document.activeElement === day) moveFocus.current = false;
  });

  function choose(date: string) {
    if (past(date)) return;
    setFocus(date);
    if (selected.has(date)) {
      setNotice(`${longDate(date)} is already selected.`);
      return;
    }
    setNotice(`${longDate(date)} added.`);
    onChange(sortDates([...value, date]));
  }
  const remove = (date: string) => onChange(value.filter((d) => d !== date));
  const go = (date: string) => {
    if (!inRange(date)) return;
    // A move towards the past stops at today: past days cannot take the keyboard.
    const next = past(date) ? today : date;
    if (next === active) return;
    moveFocus.current = true;
    setFocus(next);
  };

  function onGridKey(e: KeyboardEvent<HTMLDivElement>) {
    const day = weekdayOf(active);
    const moves: Record<string, string> = {
      ArrowLeft: addDays(active, -1),
      ArrowRight: addDays(active, 1),
      ArrowUp: addDays(active, -7),
      ArrowDown: addDays(active, 7),
      Home: addDays(active, -day),
      End: addDays(active, 6 - day),
      PageUp: addMonths(active, e.shiftKey ? -12 : -1),
      PageDown: addMonths(active, e.shiftKey ? 12 : 1),
    };
    const target = moves[e.key];
    if (!target) return;
    e.preventDefault();
    go(target);
  }

  const summary = count(value.length);
  const grid = monthGrid(view.year, view.month);

  return (
    <div className="admin-field block space-y-1.5" role="group" aria-label={label}>
      <span className="text-[13px] font-semibold text-foreground">{label}</span>
      <button
        ref={trigger}
        type="button"
        className={FIELD}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${summary}. Choose dates`}
        onClick={() => (open ? hide(false) : show())}
      >
        <span className={value.length ? "" : "text-muted/70"}>{value.length ? "Add more dates" : "Select dates"}</span>
        <CalendarDays className="size-4 shrink-0 text-muted" aria-hidden />
      </button>

      {value.length > 0 && (
        <div className="space-y-1.5">
          <ul className="flex flex-wrap gap-1.5" aria-label={`${label}: selected dates`}>
            {value.map((date, i) => {
              const valid = !!parseYmd(date);
              return (
                <li key={`${date}-${i}`} className={`inline-flex items-center gap-1 rounded-full border py-0.5 pl-2.5 pr-1 text-xs font-semibold ${valid ? "border-border bg-surface-2 text-foreground" : "border-danger text-danger"}`}>
                  <span title={valid ? date : "Not a real date"}>{displayDate(date)}</span>
                  <button type="button" className="flex size-5 items-center justify-center rounded-full hover:bg-border/60 focus-visible:outline-2 focus-visible:outline-primary" aria-label={`Remove ${displayDate(date)}`} onClick={() => remove(date)}>
                    <X className="size-3" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="flex items-center justify-between gap-3 text-xs text-muted">
            <span aria-live="polite">{summary}</span>
            <button type="button" className="font-semibold text-primary-ink hover:underline focus-visible:outline-2 focus-visible:outline-primary" onClick={() => onChange([])}>
              Clear all
            </button>
          </div>
        </div>
      )}

      {hint && !error && <span className="block text-xs text-muted">{hint}</span>}
      {error && <span className="block text-xs text-danger">{error}</span>}

      {open &&
        createPortal(
          <div
            ref={popup}
            role="dialog"
            aria-label={`${label}: choose dates`}
            style={{ ...box, zIndex: 1000, overflowY: "auto", visibility: box ? "visible" : "hidden" }}
            className="rounded-2xl border border-border bg-surface p-3 shadow-card"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                hide(true);
              }
            }}
          >
            <div className="mb-2 flex items-center justify-between gap-1">
              <div className="flex">
                <button type="button" className={NAV} aria-label="Previous year" disabled={!canGoBack(12)} onClick={() => go(addMonths(active, -12))}>
                  <ChevronsLeft className="size-4" aria-hidden />
                </button>
                <button type="button" className={NAV} aria-label="Previous month" disabled={!canGoBack(1)} onClick={() => go(addMonths(active, -1))}>
                  <ChevronLeft className="size-4" aria-hidden />
                </button>
              </div>
              <div id={`${uid}-title`} className="text-sm font-bold" aria-live="polite">
                {MONTHS[view.month - 1]} {view.year}
              </div>
              <div className="flex">
                <button type="button" className={NAV} aria-label="Next month" onClick={() => go(addMonths(active, 1))}>
                  <ChevronRight className="size-4" aria-hidden />
                </button>
                <button type="button" className={NAV} aria-label="Next year" onClick={() => go(addMonths(active, 12))}>
                  <ChevronsRight className="size-4" aria-hidden />
                </button>
              </div>
            </div>

            <div role="grid" aria-labelledby={`${uid}-title`} onKeyDown={onGridKey}>
              <div role="row" className="grid grid-cols-7">
                {WEEKDAYS.map((d) => (
                  <div key={d} role="columnheader" aria-label={d} className="py-1 text-center text-[11px] font-bold uppercase tracking-wide text-muted">
                    {d.slice(0, 3)}
                  </div>
                ))}
              </div>
              {grid.map((week, w) => (
                <div key={w} role="row" className="grid grid-cols-7">
                  {week.map((date, i) =>
                    date ? (
                      <div key={date} role="gridcell" aria-selected={selected.has(date)} className="p-0.5">
                        <button
                          type="button"
                          data-day={date}
                          data-past={past(date) ? "true" : undefined}
                          disabled={past(date)}
                          tabIndex={date === active ? 0 : -1}
                          aria-label={`${longDate(date)}${selected.has(date) ? ", selected" : ""}${date === today ? ", today" : ""}${past(date) ? ", not available" : ""}`}
                          onClick={() => choose(date)}
                          className={`flex h-12 w-full items-center justify-center rounded-lg text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary sm:h-10 ${past(date) ? `cursor-not-allowed ${selected.has(date) ? "bg-primary/40 text-primary-fg" : "text-muted/50"}` : selected.has(date) ? "bg-primary text-primary-fg" : date === today ? "border border-primary text-primary-ink hover:bg-primary-soft" : "text-foreground hover:bg-surface-2"}`}
                        >
                          {Number(date.slice(8))}
                        </button>
                      </div>
                    ) : (
                      <div key={`blank-${w}-${i}`} role="gridcell" aria-hidden />
                    ),
                  )}
                </div>
              ))}
            </div>

            <div className="mt-2 flex items-center justify-between gap-3 border-t border-border pt-2">
              <span className="text-xs text-muted" aria-live="polite">{notice || summary}</span>
              <button type="button" className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-fg hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" onClick={() => hide(true)}>
                Done
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
