/** Pure Fly Points rules: earning, tiers, spending and expiry. All integer maths. */

export type TierName = 'MEMBER' | 'SILVER' | 'GOLD' | 'PLATINUM';
export const TIER_NAMES: TierName[] = ['MEMBER', 'SILVER', 'GOLD', 'PLATINUM'];
const TIER_LABEL: Record<TierName, string> = { MEMBER: 'Member', SILVER: 'Silver', GOLD: 'Gold', PLATINUM: 'Platinum' };

export interface TierRule {
  tier: TierName;
  minQualifyingPoints: number;
  earnBps: number;
  label: string;
}

/** What an admin can change in Fly Points settings. Points already held keep the value they were earned at. */
export interface LoyaltySettings {
  /** What 100 points earned from now on are worth (paise): 2,500 is ₹0.25 a point, 25 is ₹0.25 per 100 points. */
  paisePer100Points: number;
  /** Points may pay at most this share of a booking (bps of its total), across all its payments. */
  maxShareBps: number;
  minRedeemPoints: number;
  /** Points expire this many months after they came in. */
  expiryMonths: number;
  /** The customer is told this many days before points expire. */
  expiryNoticeDays: number;
  tiers: TierRule[];
}

export const LOYALTY = {
  /** Default earning: 1 point per INR 100 paid (each service's rate is set in admin). */
  PAISE_PER_POINT: 10_000,
  /** Points earned over this window decide the tier. */
  QUALIFYING_DAYS: 365,
} as const;

export const DEFAULT_TIERS: TierRule[] = [
  { tier: 'MEMBER', minQualifyingPoints: 0, earnBps: 10_000, label: 'Member' },
  { tier: 'SILVER', minQualifyingPoints: 1_000, earnBps: 12_500, label: 'Silver' },
  { tier: 'GOLD', minQualifyingPoints: 5_000, earnBps: 15_000, label: 'Gold' },
  { tier: 'PLATINUM', minQualifyingPoints: 15_000, earnBps: 20_000, label: 'Platinum' },
];

export const DEFAULT_SETTINGS: LoyaltySettings = { paisePer100Points: 2_500, maxShareBps: 2_000, minRedeemPoints: 100, expiryMonths: 24, expiryNoticeDays: 30, tiers: DEFAULT_TIERS };

/** Every service that earns Fly Points (an admin can change each rate). The club fee earns none. */
export const EARNING_SERVICES = ['packages', 'experiences', 'events', 'cruises', 'cruise-sailings', 'flights', 'hotels', 'bus', 'cabs', 'self-drive'] as const;
export const NO_POINTS_CATEGORIES = new Set(['club']);

/** Why these settings cannot be saved, or nothing. Limits stop a typing mistake from costing money. */
export function settingsIssue(s: LoyaltySettings): string | undefined {
  const whole = (n: number) => Number.isInteger(n);
  if (!whole(s.paisePer100Points) || s.paisePer100Points < 1 || s.paisePer100Points > 100_000) return '100 Fly Points must be worth between ₹0.01 and ₹1,000';
  if (!whole(s.maxShareBps) || s.maxShareBps < 0 || s.maxShareBps > 5_000) return 'Points can pay between 0% and 50% of a booking';
  if (!whole(s.minRedeemPoints) || s.minRedeemPoints < 1 || s.minRedeemPoints > 100_000) return 'The fewest points used at a time must be 1 to 1,00,000';
  if (!whole(s.expiryMonths) || s.expiryMonths < 6 || s.expiryMonths > 120) return 'Points must last 6 to 120 months';
  if (!whole(s.expiryNoticeDays) || s.expiryNoticeDays < 1 || s.expiryNoticeDays > 90) return 'The expiry reminder must go 1 to 90 days before';
  if (s.tiers.length !== TIER_NAMES.length || s.tiers.some((t, i) => t.tier !== TIER_NAMES[i])) return 'Give all four tiers in order';
  if (s.tiers[0]!.minQualifyingPoints !== 0 || s.tiers[0]!.earnBps !== 10_000) return 'Member starts at 0 points and earns ×1';
  for (let i = 1; i < s.tiers.length; i++) {
    const t = s.tiers[i]!;
    const prev = s.tiers[i - 1]!;
    if (!whole(t.minQualifyingPoints) || t.minQualifyingPoints <= prev.minQualifyingPoints) return `${TIER_LABEL[t.tier]} must need more points than ${TIER_LABEL[prev.tier]}`;
    if (!whole(t.earnBps) || t.earnBps < prev.earnBps || t.earnBps > 50_000) return `${TIER_LABEL[t.tier]} must earn at least as much as ${TIER_LABEL[prev.tier]}, and at most ×5`;
  }
  return undefined;
}

/** Tiers always carry their labels, whatever was stored. */
export const withLabels = (tiers: Array<Omit<TierRule, 'label'> & { label?: string }>): TierRule[] => tiers.map((t) => ({ ...t, label: TIER_LABEL[t.tier] }));

export const tierFor = (qualifyingPoints: number, tiers: TierRule[] = DEFAULT_TIERS): TierName => [...tiers].reverse().find((t) => qualifyingPoints >= t.minQualifyingPoints)!.tier;
export const earnBpsFor = (tier: TierName, tiers: TierRule[] = DEFAULT_TIERS): number => tiers.find((t) => t.tier === tier)!.earnBps;

/** Points for a payment. The base rate is floored first, then the tier bonus applied and floored again. */
export function pointsFor(paidPaise: number, tier: TierName, paisePerPoint: number = LOYALTY.PAISE_PER_POINT, bonusBps = 0, tiers: TierRule[] = DEFAULT_TIERS): number {
  if (!Number.isInteger(paidPaise) || paidPaise <= 0 || !Number.isInteger(paisePerPoint) || paisePerPoint <= 0) return 0;
  const base = Math.floor(paidPaise / paisePerPoint);
  return Math.floor((base * (earnBpsFor(tier, tiers) + Math.max(0, bonusBps))) / 10_000);
}

/**
 * What a booking earns on: money really paid and kept, without GST and TCS, and without the part paid with Fly Points.
 * The tax share comes from the booking's own price breakdown.
 */
export function earnableBase(b: { totalPaise: number; paidPaise: number; refundedPaise: number; pointsPaidPaise: number; gstPaise: number; tcsPaise: number }): number {
  if (b.totalPaise <= 0) return 0;
  const kept = Math.max(0, Math.min(b.paidPaise, b.totalPaise) - b.refundedPaise - b.pointsPaidPaise);
  const net = Math.max(0, b.totalPaise - b.gstPaise - b.tcsPaise);
  return Math.floor((kept * net) / b.totalPaise);
}

/** A batch of points that came in together: what is left, when it expires, and what each of its points is worth. */
export interface Lot {
  id: string;
  remaining: number;
  expiresAt: Date;
  paisePer100Points: number;
}

export interface UsedLot {
  id: string;
  points: number;
  expiresAt: string;
  paisePer100Points: number;
}

const byExpiry = (a: Lot, b: Lot) => a.expiresAt.getTime() - b.expiresAt.getTime();
/** What points are worth, each at its own value per 100, rounded down to whole paise once. */
export const valueOf = (used: Array<{ points: number; paisePer100Points: number }>): number => Math.floor(used.reduce((s, u) => s + u.points * u.paisePer100Points, 0) / 100);

/** "N points = ₹X" as paise per 100 points, or nothing when it does not come out in whole hundredths of a paise. */
export function per100From(points: number, rupees: number): number | undefined {
  if (!Number.isInteger(points) || points <= 0 || !(rupees > 0)) return undefined;
  const v = (Math.round(rupees * 100) * 100) / points;
  return Number.isInteger(v) ? v : undefined;
}

/** Points taken oldest-expiry first, each at its own value. `short` is what the lots could not cover. */
export function takeFromLots(lots: Lot[], points: number): { used: UsedLot[]; short: number; valuePaise: number } {
  const used: UsedLot[] = [];
  let left = points;
  for (const l of [...lots].sort(byExpiry)) {
    if (left <= 0) break;
    const take = Math.min(l.remaining, left);
    if (take <= 0) continue;
    used.push({ id: l.id, points: take, expiresAt: l.expiresAt.toISOString(), paisePer100Points: l.paisePer100Points });
    left -= take;
  }
  return { used, short: Math.max(0, left), valuePaise: valueOf(used) };
}

/** The most rupees points may pay on one payment: the share limit across the booking, and what is due now less INR 1 for the card. */
export function spendLimitPaise(a: { bookingTotalPaise: number; alreadyPaise: number; dueNowPaise: number; maxShareBps: number }): number {
  const shareLeft = Math.floor((a.bookingTotalPaise * a.maxShareBps) / 10_000) - a.alreadyPaise;
  return Math.max(0, Math.min(shareLeft, a.dueNowPaise - 100));
}

/** The most points (oldest first) whose value stays within `limitPaise`, and what they are worth. */
export function pointsWithin(lots: Lot[], limitPaise: number): { points: number; valuePaise: number } {
  // In hundredths of a paise, so values below a paise a point add up exactly.
  const limit = Math.max(0, limitPaise) * 100;
  let points = 0;
  let units = 0;
  for (const l of [...lots].sort(byExpiry)) {
    if (l.paisePer100Points <= 0) continue;
    const fit = Math.min(l.remaining, Math.floor((limit - units) / l.paisePer100Points));
    if (fit <= 0) break;
    points += fit;
    units += fit * l.paisePer100Points;
    if (fit < l.remaining) break;
  }
  return { points, valuePaise: Math.floor(units / 100) };
}

export function addMonths(d: Date, months: number): Date {
  const out = new Date(d);
  out.setUTCMonth(out.getUTCMonth() + months);
  return out;
}

/** Where the customer stands and what the next tier needs. */
export function progress(qualifyingPoints: number, tiers: TierRule[] = DEFAULT_TIERS): { tier: TierName; next?: { tier: TierName; label: string; pointsNeeded: number }; percentToNext: number } {
  const tier = tierFor(qualifyingPoints, tiers);
  const i = tiers.findIndex((t) => t.tier === tier);
  const next = tiers[i + 1];
  if (!next) return { tier, percentToNext: 100 };
  const floor = tiers[i]!.minQualifyingPoints;
  return { tier, next: { tier: next.tier, label: next.label, pointsNeeded: next.minQualifyingPoints - qualifyingPoints }, percentToNext: Math.floor(((qualifyingPoints - floor) / (next.minQualifyingPoints - floor)) * 100) };
}

export function redeemIssue(points: number, balance: number, minRedeemPoints = DEFAULT_SETTINGS.minRedeemPoints): string | undefined {
  if (!Number.isInteger(points) || points <= 0) return 'Enter a whole number of points';
  if (points < minRedeemPoints) return `Redeem at least ${minRedeemPoints} points`;
  if (points > balance) return 'You do not have that many points';
  return undefined;
}
