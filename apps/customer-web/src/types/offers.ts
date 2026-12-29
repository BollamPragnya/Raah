import type { Media } from "./api";

/** An offer card written and published by the admin for one service. */
export interface ServiceOfferCard {
  id: string;
  /** flights | hotels | holidays | cruises | bus | cabs | self_drive | experiences | events */
  service: string;
  title: string;
  subtitle: string | null;
  highlight: string | null;
  couponCode: string | null;
  description: string | null;
  terms: string[];
  ctaLabel: string | null;
  /** Already defaulted to the service's own page by the API when the admin left it blank. */
  href: string;
  image: Media | null;
  startsAt: string;
  endsAt: string | null;
  /** What the code is worth and who it is for, as checkout applies it. */
  rules?: ServiceOfferRules;
}

export interface ServiceOfferRules {
  discountKind: "PERCENT" | "FLAT" | null;
  /** Percent, or rupees for a flat discount. */
  discountValue: number | null;
  maxDiscountPaise: number | null;
  minOrderPaise: number;
  minPax: number | null;
  destinations: string[];
  packages: string[];
  /** DOMESTIC_ONLY | INTL_ONLY */
  flightScope: string | null;
}
