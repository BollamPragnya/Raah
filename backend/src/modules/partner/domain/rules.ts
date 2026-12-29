/** Pure partner rules: money split, date ranges, and what a partner may submit. */

export const PARTNER_TYPES = ['ACTIVITY', 'OTHER'] as const;
export const LISTING_TYPES = ['experience', 'package'] as const;
export type ListingType = (typeof LISTING_TYPES)[number];
export const PRODUCT_FOR_LISTING: Record<ListingType, 'EXPERIENCE' | 'PACKAGE' | 'CRUISE' | 'PROPERTY'> = {
  experience: 'EXPERIENCE',
  package: 'PACKAGE',
};
/** Which catalogue entity types each kind of partner may propose. */
export const ALLOWED_LISTINGS: Record<(typeof PARTNER_TYPES)[number], ListingType[]> = {
  ACTIVITY: ['experience', 'package'],
  OTHER: ['experience', 'package'],
};

export const MAX_COMMISSION_BPS = 5000;

/** Commission is taken off the gross sale; the partner is owed the rest. Integer paise, rounded half-up. */
export function splitPayable(grossPaise: number, commissionBps: number): { commissionPaise: number; netPaise: number } {
  if (!Number.isInteger(grossPaise) || grossPaise < 0) throw new Error('gross must be a non-negative integer');
  if (!Number.isInteger(commissionBps) || commissionBps < 0 || commissionBps > MAX_COMMISSION_BPS) throw new Error('commission out of range');
  const commissionPaise = Math.floor((grossPaise * commissionBps + 5000) / 10_000);
  return { commissionPaise, netPaise: grossPaise - commissionPaise };
}

const DAY = 86_400_000;
export const parseDay = (s: string): Date | undefined => (/^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) ? new Date(`${s}T00:00:00Z`) : undefined);
export const isoDay = (d: Date): string => d.toISOString().slice(0, 10);

/** Inclusive list of days; refuses reversed or huge ranges so one request cannot write thousands of rows. */
export function daysBetween(from: Date, to: Date, max = 366): Date[] {
  const n = Math.round((to.getTime() - from.getTime()) / DAY) + 1;
  if (n < 1) throw new Error('The end date is before the start date');
  if (n > max) throw new Error(`A range can cover at most ${max} days`);
  return Array.from({ length: n }, (_, i) => new Date(from.getTime() + i * DAY));
}

export const rangesOverlap = (a: { from: Date; to: Date }, b: { from: Date; to: Date }): boolean => a.from <= b.to && b.from <= a.to;

/** A listing must be complete enough to publish before it can be sent for approval. */
export function listingIssues(entityType: ListingType, data: Record<string, unknown>): string[] {
  const issues: string[] = [];
  const need = (k: string) => {
    const v = data[k];
    if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) issues.push(`${k} is required`);
  };
  need('title');
  need('slug');
  need('destinationId');
  need('basePricePaise');
  return issues;
}
