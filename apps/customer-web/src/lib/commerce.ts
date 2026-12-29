/** What the site sells online, from the API's /config/commerce (PAYMENT_ENABLED_CATEGORIES). Shared by server and client code. */
export type CommerceCategory = "packages" | "experiences" | "cruises" | "cruise-sailings" | "flights" | "hotels";

export interface Commerce {
  paymentEnabled: CommerceCategory[];
  enquiryOnly: CommerceCategory[];
  insuranceEnabled: boolean;
  clubEnabled: boolean;
  advancePercent: number;
  advanceMinDaysBeforeTrip: number;
  balanceDueDaysBeforeTrip: number;
}

/** Used if the API cannot be reached: the safe side, nothing extra on sale, no fares shown. */
export const DEFAULT_COMMERCE: Commerce = {
  paymentEnabled: ["packages", "experiences", "cruises"],
  enquiryOnly: ["cruise-sailings", "flights", "hotels"],
  insuranceEnabled: false,
  clubEnabled: false,
  advancePercent: 25,
  advanceMinDaysBeforeTrip: 30,
  balanceDueDaysBeforeTrip: 15,
};

export const isEnquiryOnly = (c: Commerce, category: CommerceCategory): boolean => !c.paymentEnabled.includes(category);

/** The line shown wherever a category is booked through consultants. */
export const CONSULTANT_ONLY_NOTE = "Flight, hotel and cruise bookings are currently handled by our travel consultants.";
