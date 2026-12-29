import type { AppConfig } from './app.config';

/** The categories the website sells; each product type belongs to one. */
export const COMMERCE_CATEGORIES = ['packages', 'experiences', 'events', 'cruises', 'cruise-sailings', 'flights', 'hotels'] as const;
export type CommerceCategory = (typeof COMMERCE_CATEGORIES)[number];

const BY_PRODUCT: Record<string, CommerceCategory> = {
  PACKAGE: 'packages',
  CUSTOM_PACKAGE: 'packages',
  EXPERIENCE: 'experiences',
  EVENT: 'events',
  CRUISE: 'cruises',
  CRUISE_SAILING: 'cruise-sailings',
  FLIGHT: 'flights',
  HOTEL: 'hotels',
  ROOM_TYPE: 'hotels',
  STAY: 'hotels',
};

export const categoryOf = (productType: string): CommerceCategory | undefined => BY_PRODUCT[productType];

/** Categories open for online payment (PAYMENT_ENABLED_CATEGORIES); unknown names are ignored. */
export function paymentEnabled(cfg: Pick<AppConfig, 'PAYMENT_ENABLED_CATEGORIES'>): Set<CommerceCategory> {
  const wanted = cfg.PAYMENT_ENABLED_CATEGORIES.split(',').map((s) => s.trim().toLowerCase());
  return new Set(COMMERCE_CATEGORIES.filter((c) => wanted.includes(c)));
}

export const canPayOnline = (cfg: Pick<AppConfig, 'PAYMENT_ENABLED_CATEGORIES'>, productType: string): boolean => {
  const c = categoryOf(productType);
  return !!c && paymentEnabled(cfg).has(c);
};

/** What the website needs to decide between "Book" and "Request a call back", and to state the payment schedule. */
export function commerceSettings(cfg: AppConfig) {
  const enabled = paymentEnabled(cfg);
  return {
    paymentEnabled: [...enabled],
    enquiryOnly: COMMERCE_CATEGORIES.filter((c) => !enabled.has(c)),
    insuranceEnabled: cfg.INSURANCE_ENABLED,
    advancePercent: cfg.TOKEN_PAYMENT_BPS / 100,
    advanceMinDaysBeforeTrip: cfg.TOKEN_MIN_DAYS_BEFORE_TRIP,
    balanceDueDaysBeforeTrip: cfg.BALANCE_DUE_DAYS_BEFORE_TRIP,
  };
}
