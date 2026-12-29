/**
 * Rules for the offer cards the admin writes for a service page. These decide only what the storefront shows; the
 * money a code is worth stays in Coupon, so an offer can never quietly disagree with the discount actually applied.
 */

/** Matches the keys in site/services, so an offer cannot be filed under a service the storefront does not have. */
export const OFFER_SERVICES = ['holidays', 'experiences', 'events'] as const;
export type OfferService = (typeof OFFER_SERVICES)[number];

export const isOfferService = (value: string): value is OfferService => (OFFER_SERVICES as readonly string[]).includes(value);

/** Where the storefront shows a service's offers. Used for the default "see all" link and to validate ctaUrl targets. */
export const SERVICE_PATH: Record<OfferService, string> = {
  holidays: '/search?type=package',
  experiences: '/search?type=experience',
  events: '/events',
};

export interface OfferWindow {
  status: string;
  startsAt: Date;
  endsAt: Date | null;
  deletedAt: Date | null;
}

/**
 * An offer is on the storefront only while it is published, not deleted, and inside its own dates. Scheduling is
 * therefore just data: nothing has to run at midnight for an offer to start or stop.
 */
export function isLive(o: OfferWindow, now = new Date()): boolean {
  if (o.deletedAt || o.status !== 'PUBLISHED') return false;
  if (o.startsAt.getTime() > now.getTime()) return false;
  return !o.endsAt || o.endsAt.getTime() > now.getTime();
}

/** What the admin list shows in the status column, which is more than the stored status alone can say. */
export function liveState(o: OfferWindow, now = new Date()): 'Draft' | 'Scheduled' | 'Live' | 'Ended' | 'Deleted' {
  if (o.deletedAt) return 'Deleted';
  if (o.status !== 'PUBLISHED') return 'Draft';
  if (o.startsAt.getTime() > now.getTime()) return 'Scheduled';
  if (o.endsAt && o.endsAt.getTime() <= now.getTime()) return 'Ended';
  return 'Live';
}

/** Fields worth recording a before/after for; views and clicks change constantly and would drown the history. */
const TRACKED = ['service', 'title', 'subtitle', 'highlight', 'couponCode', 'description', 'terms', 'ctaLabel', 'ctaUrl', 'imageMediaId', 'startsAt', 'endsAt', 'status', 'sortOrder'] as const;

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** `{ field: { from, to } }` for everything this edit actually changed, so the history reads as a list of changes. */
export function diff(before: Record<string, unknown> | undefined, after: Record<string, unknown>): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of TRACKED) {
    const from = before?.[key];
    const to = after[key];
    if (before && !same(from, to)) out[key] = { from: from ?? null, to: to ?? null };
  }
  return out;
}
