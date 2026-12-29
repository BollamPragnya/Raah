/**
 * Everyday travel services sold as quote requests: a consultant confirms availability and the final fare.
 * Rates here only drive the "about" figure shown on screen; replace them with the real rate card.
 */
export type ServiceKind = "insurance";

export const SERVICE_META: Record<ServiceKind, { title: string; lead: string; interest: string; blurb: string; path: string }> = {
  insurance: {
    title: "Travel insurance",
    lead: "Cover for trips in India and abroad",
    interest: "Insurance",
    blurb: "Medical, trip delay, baggage and cancellation cover. Compare plans and get the policy issued by a consultant.",
    path: "/insurance",
  },
};

export const INSURANCE_REGIONS = [
  { id: "india", label: "Within India", perDay: 30 },
  { id: "asia", label: "Asia", perDay: 90 },
  { id: "europe", label: "Europe / Schengen", perDay: 160 },
  { id: "usa", label: "USA / Canada", perDay: 240 },
  { id: "world", label: "Worldwide", perDay: 200 },
] as const;

export const INSURANCE_PLANS = [
  { id: "basic", label: "Basic", mult: 1, cover: "Medical emergencies and baggage loss" },
  { id: "standard", label: "Standard", mult: 1.5, cover: "Basic plus trip delay and cancellation" },
  { id: "premium", label: "Premium", mult: 2.2, cover: "Standard plus adventure sports and higher limits" },
] as const;

/** Whole days between two yyyy-mm-dd dates, counting both ends (a same-day rental is 1 day). */
export function daysBetween(from: string, to: string): number {
  if (!from || !to) return 0;
  const ms = new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime();
  return Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 86_400_000) + 1 : 0;
}

/** Travellers over 60 cost more to cover. */
export function insuranceEstimate(regionId: string, planId: string, days: number, travellers: number, oldest: number): number {
  const r = INSURANCE_REGIONS.find((x) => x.id === regionId);
  const p = INSURANCE_PLANS.find((x) => x.id === planId);
  if (!r || !p || days <= 0 || travellers <= 0) return 0;
  const ageFactor = oldest > 60 ? 1.8 : 1;
  return Math.round(r.perDay * p.mult * days * travellers * ageFactor);
}
