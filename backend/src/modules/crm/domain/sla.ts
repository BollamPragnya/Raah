import { istClock } from './assignment';

/** A team's working calendar (IST). `allHours` = 24x7. */
export interface TeamCalendar {
  workDays: number[]; // 0 = Sunday
  startMin: number; // minutes after midnight IST
  endMin: number;
  allHours: boolean;
  holidays: string[]; // YYYY-MM-DD (IST)
}

export const DEFAULT_CALENDAR: TeamCalendar = { workDays: [1, 2, 3, 4, 5, 6], startMin: 9 * 60, endMin: 21 * 60, allHours: false, holidays: [] };

/** How fast each kind of request must be answered: the first breach alerts, the second moves it to the team queue. */
export interface SlaPolicy {
  key: string;
  firstMinutes: number;
  secondAfterMinutes: number;
  /** Runs around the clock whatever the team's hours (the customer was promised it). */
  allHours: boolean;
}

export const SLA_POLICIES: Record<string, SlaPolicy> = {
  BOOKING_ENQUIRY: { key: 'BOOKING_ENQUIRY', firstMinutes: 5, secondAfterMinutes: 10, allHours: true },
  MISSED_CALL: { key: 'MISSED_CALL', firstMinutes: 15, secondAfterMinutes: 15, allHours: false },
  SERVICE_ENQUIRY: { key: 'SERVICE_ENQUIRY', firstMinutes: 60, secondAfterMinutes: 30, allHours: false },
  DEFAULT: { key: 'DEFAULT', firstMinutes: 45, secondAfterMinutes: 30, allHours: false },
};

export const policyFor = (source: string): SlaPolicy => SLA_POLICIES[source] ?? SLA_POLICIES.DEFAULT!;

const ymd = (at: Date): string => new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);

const isOpen = (cal: TeamCalendar, at: Date): boolean => {
  if (cal.allHours) return true;
  const { day, minute } = istClock(at);
  return cal.workDays.includes(day) && !cal.holidays.includes(ymd(at)) && minute >= cal.startMin && minute < cal.endMin;
};

/** When the clock starts: now if the team is working, else the team's next opening (holidays skipped, at most 3 weeks). */
export function slaStart(createdAt: Date, cal: TeamCalendar = DEFAULT_CALENDAR): Date {
  if (isOpen(cal, createdAt)) return createdAt;
  const { minute } = istClock(createdAt);
  for (let add = 0; add <= 21; add++) {
    const minutesUntil = add * 1440 - minute + cal.startMin;
    if (minutesUntil <= 0) continue;
    const candidate = new Date(createdAt.getTime() + minutesUntil * 60_000);
    if (isOpen(cal, candidate)) return candidate;
  }
  return createdAt;
}

/**
 * Adds working minutes on the team's calendar: a 45-minute clock started at 20:50 with the team closing at 21:00
 * runs 10 minutes tonight and 35 tomorrow morning.
 */
export function addWorkingMinutes(start: Date, minutes: number, cal: TeamCalendar): Date {
  if (cal.allHours) return new Date(start.getTime() + minutes * 60_000);
  let at = slaStart(start, cal);
  let left = minutes;
  for (let guard = 0; guard < 60 && left > 0; guard++) {
    const { minute } = istClock(at);
    const untilClose = cal.endMin - minute;
    if (left <= untilClose) return new Date(at.getTime() + left * 60_000);
    left -= untilClose;
    at = slaStart(new Date(at.getTime() + untilClose * 60_000), cal);
  }
  return at;
}

/** Due times for a new request's clock. */
export function timerTimes(createdAt: Date, source: string, cal: TeamCalendar): { dueAt: Date; secondDueAt: Date; policy: string } {
  const p = policyFor(source);
  const effective = p.allHours ? { ...cal, allHours: true } : cal;
  const dueAt = addWorkingMinutes(createdAt, p.firstMinutes, effective);
  return { dueAt, secondDueAt: addWorkingMinutes(dueAt, p.secondAfterMinutes, effective), policy: p.key };
}

export interface SlaTimerState {
  dueAt: Date;
  secondDueAt: Date | null;
  escalatedLevel: 0 | 1 | 2;
  satisfiedAt: Date | null;
}

/** Which escalation (if any) is due now. Each level fires once, the second only after the first. */
export function dueEscalation(t: SlaTimerState, now: Date): 1 | 2 | undefined {
  if (t.satisfiedAt) return undefined;
  if (t.escalatedLevel < 2 && t.secondDueAt && now >= t.secondDueAt) return 2;
  if (t.escalatedLevel < 1 && now >= t.dueAt) return 1;
  return undefined;
}

/** Minutes promised to the customer, for the acknowledgement message. */
export const promisedMinutes = (source: string): number => policyFor(source).firstMinutes;
