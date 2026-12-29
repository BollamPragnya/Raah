/**
 * Calendar-date helpers for the date picker. A date is only ever the text YYYY-MM-DD, and every step (next day, next month,
 * the day of the week) is plain calendar arithmetic in UTC, so no timezone can move a date to the day before or after.
 */
import { isRealDate } from "@/lib/admin-settings-validation";

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3));
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const pad = (n: number, width = 2) => String(n).padStart(width, "0");
export const toYmd = (year: number, month: number, day: number): string => `${pad(year, 4)}-${pad(month)}-${pad(day)}`;

export interface Ymd {
  year: number;
  month: number; // 1 to 12
  day: number;
}

/** The parts of a real calendar date, or nothing for text that is not one. */
export function parseYmd(value: string): Ymd | undefined {
  if (!isRealDate(value)) return undefined;
  return { year: Number(value.slice(0, 4)), month: Number(value.slice(5, 7)), day: Number(value.slice(8, 10)) };
}

/** 8 Nov 2026. Text that is not a real date is shown as it is, so it can still be seen and removed. */
export function displayDate(value: string): string {
  const d = parseYmd(value);
  return d ? `${d.day} ${MONTHS_SHORT[d.month - 1]} ${d.year}` : value;
}

/** 8 November 2026, for screen readers. */
export function longDate(value: string): string {
  const d = parseYmd(value);
  return d ? `${d.day} ${MONTHS[d.month - 1]} ${d.year}` : value;
}

const utc = (year: number, month: number, day: number): Date => {
  const date = new Date(Date.UTC(2000, 0, 1));
  date.setUTCFullYear(year, month - 1, day);
  return date;
};
const fromUtc = (date: Date): string => toYmd(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());

export const daysInMonth = (year: number, month: number): number => utc(year, month + 1, 0).getUTCDate();
export const weekdayOf = (value: string): number => {
  const d = parseYmd(value)!;
  return utc(d.year, d.month, d.day).getUTCDay();
};

export function addDays(value: string, days: number): string {
  const d = parseYmd(value)!;
  return fromUtc(utc(d.year, d.month, d.day + days));
}

/** The same day in another month, or the last day of it when that month is shorter (31 Jan + 1 month is 28 Feb). */
export function addMonths(value: string, months: number): string {
  const d = parseYmd(value)!;
  const first = utc(d.year, d.month + months, 1);
  const year = first.getUTCFullYear();
  const month = first.getUTCMonth() + 1;
  return toYmd(year, month, Math.min(d.day, daysInMonth(year, month)));
}

/** Weeks of a month, Sunday first, with nothing in the cells before the 1st and after the last day. */
export function monthGrid(year: number, month: number): Array<Array<string | null>> {
  const lead = utc(year, month, 1).getUTCDay();
  const cells: Array<string | null> = [...Array<null>(lead).fill(null), ...Array.from({ length: daysInMonth(year, month) }, (_, i) => toYmd(year, month, i + 1))];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

/** Today's date in Asia/Kolkata, as the team calendars count it. */
export const todayInIndia = (now: Date = new Date()): string => now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** Asia/Kolkata is UTC+05:30 all year (no daylight saving), so the next midnight there is a fixed offset away. */
const INDIA_OFFSET_MS = 5.5 * 3_600_000;
const DAY_MS = 86_400_000;
/** How long until the date in India next changes: used to refresh "today" the moment the day rolls over. */
export const msUntilNextIndiaMidnight = (now: Date = new Date()): number => DAY_MS - ((now.getTime() + INDIA_OFFSET_MS) % DAY_MS);

/** Months counted from year 0, so two months compare with plain arithmetic. */
export const monthIndex = (year: number, month: number): number => year * 12 + (month - 1);

/** Chronological, as text: a four-digit year makes that the same as by date. */
export const sortDates = (dates: string[]): string[] => [...dates].sort();

export const MIN_YEAR = 1;
export const MAX_YEAR = 9999;
export const inRange = (value: string): boolean => {
  const d = parseYmd(value);
  return !!d && d.year >= MIN_YEAR && d.year <= MAX_YEAR;
};
