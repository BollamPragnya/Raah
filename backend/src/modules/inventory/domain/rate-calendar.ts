/**
 * Pure rules for day-by-day rates (rooms per night; other products per date): ranges and weekdays, how a stay is priced
 * night by night, minimum stays, closed days, and spotting a day someone else changed meanwhile.
 */

const DAY = 86_400_000;
export const MAX_RANGE_DAYS = 366;

export const parseIsoDay = (s: string): Date | undefined =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s) ? new Date(`${s}T00:00:00Z`) : undefined;
export const isoDay = (d: Date): string => d.toISOString().slice(0, 10);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-10-28" -> "28 Oct 2026", for messages people read. Anything else is returned as given. */
export const readableDay = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : iso;
};

/**
 * Every date from `from` to `to` (both included) that falls on one of `weekdays` (0 = Sunday ... 6 = Saturday; empty
 * means every day). Refuses a reversed or over-long range so one request cannot write thousands of rows.
 */
export function expandDates(from: string, to: string, weekdays: number[] = []): string[] {
  const a = parseIsoDay(from);
  const b = parseIsoDay(to);
  if (!a || !b) throw new RangeError('Dates must look like 2026-12-31');
  const n = Math.round((b.getTime() - a.getTime()) / DAY) + 1;
  if (n < 1) throw new RangeError('The end date is before the start date');
  if (n > MAX_RANGE_DAYS) throw new RangeError(`A range can cover at most ${MAX_RANGE_DAYS} days`);
  if (weekdays.some((w) => !Number.isInteger(w) || w < 0 || w > 6)) throw new RangeError('Weekdays are 0 (Sunday) to 6 (Saturday)');
  const wanted = new Set(weekdays);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(a.getTime() + i * DAY);
    if (wanted.size === 0 || wanted.has(d.getUTCDay())) out.push(isoDay(d));
  }
  return out;
}

export interface CalendarDay {
  date: string;
  costPaise: number;
  minStay: number | null;
  closed: boolean;
}

export type StayPlan =
  | { ok: true; nights: Array<{ date: string; costPaise: number; fromCalendar: boolean }>; totalPaise: number }
  | { ok: false; reason: 'CLOSED'; date: string }
  | { ok: false; reason: 'MIN_STAY'; date: string; minNights: number };

/**
 * Prices a stay of `nights` (check-in night first) night by night: the calendar's rate where one is set, the room's
 * base price otherwise. A closed night makes the stay unbookable; the check-in night's minimum stay must be met.
 */
export function planStay(nights: string[], basePricePaise: number, calendar: CalendarDay[]): StayPlan {
  const byDate = new Map(calendar.map((c) => [c.date, c]));
  const closed = nights.find((d) => byDate.get(d)?.closed);
  if (closed) return { ok: false, reason: 'CLOSED', date: closed };
  const arrival = byDate.get(nights[0]!);
  if (arrival?.minStay && nights.length < arrival.minStay) return { ok: false, reason: 'MIN_STAY', date: nights[0]!, minNights: arrival.minStay };
  const plan = nights.map((date) => {
    const day = byDate.get(date);
    return day ? { date, costPaise: day.costPaise, fromCalendar: true } : { date, costPaise: basePricePaise, fromCalendar: false };
  });
  return { ok: true, nights: plan, totalPaise: plan.reduce((s, n) => s + n.costPaise, 0) };
}

/** The nights of a stay: check-in up to (not including) check-out. */
export function stayNights(checkIn: string, checkOut: string): string[] {
  const a = parseIsoDay(checkIn.slice(0, 10));
  const b = parseIsoDay(checkOut.slice(0, 10));
  if (!a || !b) throw new RangeError('Dates must look like 2026-12-31');
  const n = Math.round((b.getTime() - a.getTime()) / DAY);
  return Array.from({ length: Math.max(0, n) }, (_, i) => isoDay(new Date(a.getTime() + i * DAY)));
}

export interface Expected {
  itemId: string;
  date: string;
  /** When the editor loaded the day (ISO), or null if it had no row then. */
  updatedAt: string | null;
}

/** Days whose row changed (or appeared, or vanished) since the editor loaded them. */
export function conflicts(expected: Expected[], current: Array<{ itemId: string; date: string; updatedAt: Date }>): Expected[] {
  const now = new Map(current.map((c) => [`${c.itemId}|${c.date}`, c.updatedAt.toISOString()]));
  return expected.filter((e) => (now.get(`${e.itemId}|${e.date}`) ?? null) !== e.updatedAt);
}

/**
 * The cheapest night a guest can actually book in the coming `days` nights: calendar prices where a day has one (closed
 * days do not count), the base price on any day without one. Null when every night is closed.
 */
export function cheapestNight(basePricePaise: number, rows: Array<{ costPaise: number; closed: boolean }>, days: number): number | null {
  const open = rows.filter((r) => !r.closed).map((r) => r.costPaise);
  if (rows.length < days) open.push(basePricePaise);
  return open.length ? Math.min(...open) : null;
}
