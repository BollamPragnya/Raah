import { SITE } from "./site";

/**
 * Business facts used by the policy pages. Values written in double braces are not confirmed yet: they show on the
 * page exactly like that so nothing goes live by accident. Replace each one with the confirmed value (it must match the
 * Razorpay KYC and GST registration). `npm run check:placeholders` lists every one still left.
 */
export const LEGAL = {
  brand: SITE.name,
  legalName: SITE.legalName,
  registeredAddress: SITE.registeredAddress,
  corporateAddress: SITE.address,
  phone: SITE.phone,
  email: SITE.email,
  cin: "U70200KA2025PTC205716",
  gstin: "29AAMCT0994K1ZJ",
  foundedYear: "2025",
  supportHours: "Monday to Saturday, 9:00 am to 9:00 pm IST",
  grievanceOfficer: "Srinivas Kalagara and Naga Anusha Gogineni (Directors)",
  grievanceEmail: SITE.email,
  grievancePhone: SITE.phone,
  jurisdiction: "Bengaluru, Karnataka",
  cancellationSlabs: ["30 days or more before departure: 25% of the trip cost", "15 to 29 days before departure: 50% of the trip cost", "7 to 14 days before departure: 75% of the trip cost", "Less than 7 days before departure: 100% of the trip cost"],
  advanceRefundRule: "the advance is adjusted against the cancellation charges above; any amount paid beyond those charges is refunded.",
  noShowRule: "if you do not travel without cancelling, no refund is due.",
  refundDays: "10",
  confirmationSlaHours: "24",
  docsSlaDays: "3",
  resendSlaHours: "24",
  dataRetention: "8 years",
  tcsRules: "2% of the package price up to ₹10 lakh per person in a financial year, and 20% above that",
  /** The date shown as "Last updated" on every policy page. */
  updated: "29 October 2026",
} as const;
