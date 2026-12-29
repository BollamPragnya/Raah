/**
 * "Best time to call" for the booking call-back. The choice is either "Right now" (nothing is sent, as before) or a date and a
 * half-hour slot from the customer's own clock. The API has no field for it, so a chosen time still travels as the same
 * "Best time to call: …" line inside `notes`, now in a fixed format instead of free text.
 */
export const CALLBACK_DAYS_AHEAD = 60;
const SLOT_MINUTES = 30;

export interface CallbackTime {
  mode: "now" | "later";
  /** YYYY-MM-DD, local. */
  date: string;
  /** HH:mm, local, on a half-hour. */
  time: string;
}

export const NO_CALLBACK_TIME: CallbackTime = { mode: "now", date: "", time: "" };

const pad = (n: number) => String(n).padStart(2, "0");
export const localDate = (d: Date = new Date()): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return localDate(new Date(y!, m! - 1, d! + days));
}

/** Every half hour of the day: 00:00 … 23:30. */
export const CALLBACK_SLOTS: string[] = Array.from({ length: (24 * 60) / SLOT_MINUTES }, (_, i) => `${pad(Math.floor((i * SLOT_MINUTES) / 60))}:${pad((i * SLOT_MINUTES) % 60)}`);

const slotStart = (date: string, time: string): Date => {
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  return new Date(y!, m! - 1, d!, h, min);
};

/** A slot is open when it starts after now. Later days are always open. */
export const slotIsOpen = (date: string, time: string, now: Date = new Date()): boolean => slotStart(date, time).getTime() > now.getTime();

/** Earliest day with an open slot: today until its last slot has started, then tomorrow. */
export function firstCallbackDate(now: Date = new Date()): string {
  const today = localDate(now);
  return CALLBACK_SLOTS.some((s) => slotIsOpen(today, s, now)) ? today : addDays(today, 1);
}

export const lastCallbackDate = (now: Date = new Date()): string => addDays(localDate(now), CALLBACK_DAYS_AHEAD);

export const firstOpenSlot = (date: string, now: Date = new Date()): string => CALLBACK_SLOTS.find((s) => slotIsOpen(date, s, now)) ?? "";

const DATE = /^\d{4}-\d{2}-\d{2}$/u;
const TIME = /^([01]\d|2[0-3]):(00|30)$/u;
const isRealDate = (date: string) => DATE.test(date) && localDate(slotStart(date, "00:00")) === date;

/** Right now is always fine. A later time needs a real date in range and a slot that has not started yet. */
export function callbackTimeError(value: CallbackTime, now: Date = new Date()): string | undefined {
  if (value.mode === "now") return undefined;
  if (!value.date) return "Choose a date, or pick Right now.";
  if (!isRealDate(value.date)) return "Choose a valid date.";
  if (value.date < localDate(now)) return "That date has already passed. Choose today or a later date.";
  if (value.date > lastCallbackDate(now)) return `Choose a date within the next ${CALLBACK_DAYS_AHEAD} days.`;
  if (!value.time) return "Choose a time.";
  if (!TIME.test(value.time)) return "Choose a time from the list.";
  if (!slotIsOpen(value.date, value.time, now)) return "That time has already passed. Choose a later time.";
  return undefined;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const time = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** What goes after "Best time to call: " — empty for Right now, which is left out of the notes as before. */
export function callbackTimeNote(value: CallbackTime, now: Date = new Date()): string {
  if (value.mode === "now" || callbackTimeError(value, now)) return "";
  const when = slotStart(value.date, value.time);
  const day = `${WEEKDAYS[when.getDay()]}, ${when.getDate()} ${MONTHS[when.getMonth()]} ${when.getFullYear()}`;
  const zone = new Intl.DateTimeFormat("en-IN", { timeZoneName: "short" }).formatToParts(when).find((p) => p.type === "timeZoneName")?.value ?? "";
  return `${day}, ${slotLabel(time(when))}${zone ? ` ${zone}` : ""}`;
}

export const slotLabel = (time: string): string => {
  const [h, m] = time.split(":").map(Number);
  return `${h! % 12 || 12}:${pad(m!)} ${h! < 12 ? "AM" : "PM"}`;
};
