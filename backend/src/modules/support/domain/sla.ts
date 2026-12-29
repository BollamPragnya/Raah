export type TicketPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';

/** First-response targets, in hours, by priority. */
export const SLA_HOURS: Record<TicketPriority, number> = { URGENT: 1, HIGH: 4, NORMAL: 24, LOW: 72 };

export const slaDueAt = (createdAt: Date, priority: TicketPriority): Date => new Date(createdAt.getTime() + SLA_HOURS[priority] * 3_600_000);

export type SlaState = 'MET' | 'ON_TRACK' | 'AT_RISK' | 'BREACHED';

/** "At risk" = less than a quarter of the allowed time is left. */
export function slaState(t: { createdAt: Date; slaDueAt: Date; firstResponseAt: Date | null }, now: Date): SlaState {
  if (t.firstResponseAt) return t.firstResponseAt <= t.slaDueAt ? 'MET' : 'BREACHED';
  if (now > t.slaDueAt) return 'BREACHED';
  const total = t.slaDueAt.getTime() - t.createdAt.getTime();
  return t.slaDueAt.getTime() - now.getTime() < total / 4 ? 'AT_RISK' : 'ON_TRACK';
}

/** Anything from an urgent/safety-sounding message gets bumped up. A human can always change it. */
export function suggestPriority(subject: string, body: string, tripStartsInDays?: number): TicketPriority {
  const text = `${subject} ${body}`.toLowerCase();
  if (/\b(stranded|accident|hospital|emergency|police|stolen|lost passport)\b/.test(text)) return 'URGENT';
  if (tripStartsInDays !== undefined && tripStartsInDays <= 2) return 'HIGH';
  if (/\b(refund|charged twice|double charge|cancel|payment failed)\b/.test(text)) return 'HIGH';
  return 'NORMAL';
}
