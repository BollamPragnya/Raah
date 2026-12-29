export const LEAD_STATUSES = ['NEW', 'ASSIGNED', 'CONTACTED', 'FOLLOW_UP', 'INTERESTED', 'QUOTATION_SENT', 'CONVERTED', 'LOST', 'CLOSED'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const OPEN_STATUSES: readonly LeadStatus[] = ['NEW', 'ASSIGNED', 'CONTACTED', 'FOLLOW_UP', 'INTERESTED', 'QUOTATION_SENT'];
export const isOpen = (s: string): boolean => (OPEN_STATUSES as readonly string[]).includes(s);

/** Statuses a person may set by hand. CONVERTED only happens through the convert action, which also links the customer. */
const OPEN_TARGETS: readonly LeadStatus[] = ['ASSIGNED', 'CONTACTED', 'FOLLOW_UP', 'INTERESTED', 'QUOTATION_SENT', 'LOST', 'CLOSED'];

export function canMove(from: string, to: string): boolean {
  if (from === to) return false;
  if (isOpen(from)) return (OPEN_TARGETS as readonly string[]).includes(to);
  if (from === 'LOST') return to === 'NEW'; // reopen
  return false; // CONVERTED and CLOSED are final
}

export const NEEDS_REASON: readonly string[] = ['LOST'];

export const LEAD_SOURCES = ['WALK_IN', 'PHONE', 'WHATSAPP', 'WEBSITE', 'REFERRAL', 'SOCIAL', 'IMPORT', 'OTHER'] as const;
export const SERVICES = ['FLIGHT', 'HOTEL', 'HOLIDAY', 'CRUISE', 'EXPERIENCE', 'CAB', 'VISA', 'INSURANCE', 'OTHER'] as const;

export const conversionRate = (converted: number, total: number): number => (total === 0 ? 0 : Math.round((converted / total) * 1000) / 10);
