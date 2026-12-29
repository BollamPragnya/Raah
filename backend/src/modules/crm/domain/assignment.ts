export interface Consultant {
  userId: string;
  destinations: string[]; // empty = covers everything
  languages: string[]; // empty = any
  workDays: number[]; // 0 = Sunday ... 6 = Saturday (IST)
  workStartMin: number; // minutes after midnight IST
  workEndMin: number;
  active: boolean;
  lastAssignedAt: Date | null;
  /** Teams this consultant works for (empty = all). */
  teams?: string[];
  /** Most open requests they hold before new ones go elsewhere (undefined = no limit). */
  maxOpen?: number;
  /** Open requests they hold right now. */
  openCount?: number;
}

export interface LeadSkillNeeds {
  destination?: string | null;
  language?: string | null;
  team?: string | null;
  /** The consultant who served this customer before: preferred when on shift with room. */
  preferredId?: string | null;
}

export interface Assignment {
  consultantId: string;
  /** Why this person: shown in the request's history. */
  reason: 'returning-customer' | 'skills' | 'on-shift';
}

const IST_OFFSET_MIN = 330;

/** Weekday (0-6) and minutes-since-midnight in IST for an instant. */
export function istClock(at: Date): { day: number; minute: number } {
  const ist = new Date(at.getTime() + IST_OFFSET_MIN * 60_000);
  return { day: ist.getUTCDay(), minute: ist.getUTCHours() * 60 + ist.getUTCMinutes() };
}

export function isOnShift(c: Consultant, at: Date): boolean {
  const { day, minute } = istClock(at);
  return c.workDays.includes(day) && minute >= c.workStartMin && minute < c.workEndMin;
}

const norm = (s: string): string => s.trim().toLowerCase();

export function hasSkills(c: Consultant, needs: LeadSkillNeeds): boolean {
  const destOk = !needs.destination || c.destinations.length === 0 || c.destinations.map(norm).includes(norm(needs.destination));
  const langOk = !needs.language || c.languages.length === 0 || c.languages.map(norm).includes(norm(needs.language));
  return destOk && langOk;
}

export const inTeam = (c: Consultant, team?: string | null): boolean => !team || !c.teams || c.teams.length === 0 || c.teams.includes(team);
export const hasRoom = (c: Consultant): boolean => c.maxOpen === undefined || (c.openCount ?? 0) < c.maxOpen;

/** How many of the lead's needs this consultant explicitly lists (generalists score 0). */
function specialty(c: Consultant, needs: LeadSkillNeeds): number {
  let score = 0;
  if (needs.destination && c.destinations.map(norm).includes(norm(needs.destination))) score++;
  if (needs.language && c.languages.map(norm).includes(norm(needs.language))) score++;
  return score;
}

/**
 * Pull routing: a request goes only to a consultant who is working right now (active, in the request's team, on shift)
 * and free (open requests under their limit, one by default). A returning customer goes back to their previous
 * consultant when that person is free. Otherwise skilled consultants first, then anyone free; within a group
 * specialists beat generalists, then the least loaded, then whoever was assigned longest ago. Returns undefined when
 * nobody is free: the request waits in the team queue and goes to whoever finishes first (its clock still runs).
 */
export function pickConsultant(consultants: Consultant[], needs: LeadSkillNeeds, at: Date, exclude: readonly string[] = []): Assignment | undefined {
  const free = consultants.filter((c) => c.active && !exclude.includes(c.userId) && inTeam(c, needs.team) && hasRoom(c) && isOnShift(c, at));
  const preferred = needs.preferredId ? free.find((c) => c.userId === needs.preferredId) : undefined;
  if (preferred) return { consultantId: preferred.userId, reason: 'returning-customer' };
  const tiers: Array<{ pool: Consultant[]; reason: Assignment['reason'] }> = [
    { pool: free.filter((c) => hasSkills(c, needs)), reason: 'skills' },
    { pool: free, reason: 'on-shift' },
  ];
  for (const { pool, reason } of tiers) {
    if (pool.length === 0) continue;
    const best = Math.max(...pool.map((c) => specialty(c, needs)));
    const next = pool
      .filter((c) => specialty(c, needs) === best)
      .sort((a, b) => (a.openCount ?? 0) - (b.openCount ?? 0) || (a.lastAssignedAt?.getTime() ?? 0) - (b.lastAssignedAt?.getTime() ?? 0) || a.userId.localeCompare(b.userId))[0]!;
    return { consultantId: next.userId, reason };
  }
  return undefined;
}

/** Which team handles a request: booking requests and missed calls need the 24x7 desk; services have their own. */
export function teamFor(source: string): string {
  if (source === 'BOOKING_ENQUIRY' || source === 'MISSED_CALL') return 'booking-desk';
  if (source === 'SERVICE_ENQUIRY') return 'services';
  return 'holidays';
}
