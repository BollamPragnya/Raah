import type { Metadata } from "next";
import { LegalPage, type LegalSection } from "@/components/common/legal-page";
import { getCommerce } from "@/lib/commerce-server";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = { title: "Pricing", description: "How Raah prices holiday packages: per-person prices, the advance, the balance and taxes." };

export default async function PricingPage() {
  const c = await getCommerce();
  const sections: LegalSection[] = [
    {
      id: "how",
      heading: "How package prices are shown",
      body: [
        `Select "View quote" on a holiday package to see your total in Indian rupees. Your final price depends on your travel dates, hotel and room category, the number of travellers and any changes you ask for.`,
        "Our consultant confirms the final price with you before you pay. It is stated on your quote and payment link, and it does not change once your booking is confirmed.",
      ],
    },
    {
      id: "schedule",
      heading: "Advance and balance",
      body: [
        [
          `Advance: ${c.advancePercent}% of the trip price, paid to confirm your booking.`,
          `Balance: the remaining amount, due ${c.balanceDueDaysBeforeTrip} days before departure. We send a secure payment link and reminders before it is due.`,
          `Trips starting within ${c.advanceMinDaysBeforeTrip} days are paid in full when they are confirmed.`,
        ],
        "Payments can be made by card, UPI, net banking or wallet. You receive a receipt for every payment.",
      ],
    },
    {
      id: "taxes",
      heading: "Taxes",
      body: [
        "GST applies as per the law and is shown as a separate line on your quote, payment link and invoice.",
        `International holiday packages attract tax collected at source (TCS) under the Income Tax Act, shown as a separate line. We need the lead traveller's PAN for it. Current rate: ${LEGAL.tcsRules}.`,
      ],
    },
    {
      id: "included",
      heading: "What is included",
      body: ["Each package page lists what the price includes (such as hotels, meals, transfers and sightseeing) and what it does not (such as flights, visas and personal expenses). Anything not listed as included is not part of the price."],
    },
    {
      id: "other",
      heading: "Flights, hotels and cruise sailings",
      body: ["These are currently arranged by our consultants, who share the price for your exact dates on a call. No prices for them are shown or charged on the website."],
    },
    {
      id: "cancellation",
      heading: "Cancellations",
      body: ["If you cancel, the charges in our [Cancellation & Refund Policy](/refund-and-cancellation-policy) apply."],
    },
  ];
  return <LegalPage eyebrow="Pricing" title="Pricing" subtitle="How our holiday package prices, payments and taxes work." updated={LEGAL.updated} sections={sections} />;
}
