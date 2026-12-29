import type { Metadata } from "next";
import { LegalPage, type LegalSection } from "@/components/common/legal-page";
import { getCommerce } from "@/lib/commerce-server";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = { title: "Cancellation & Refund Policy", description: "How cancellations and refunds work for holiday packages and other trips booked with Raah." };

export default async function RefundPolicyPage() {
  const c = await getCommerce();
  const sections: LegalSection[] = [
    {
      id: "scope",
      heading: "What this policy covers",
      body: [
        "This policy applies to holiday packages, experiences and cruises paid for through our website or a payment link from our consultants. Flights, hotels and cruise sailings are currently arranged only through our consultants; for those, the cancellation terms are explained to you before anything is confirmed.",
        "The cancellation terms for your booking are also stated on your booking confirmation. If they differ from this page, the terms on your confirmation apply.",
      ],
    },
    {
      id: "by-you",
      heading: "If you cancel",
      body: [
        "Tell us in writing (email or WhatsApp) or from My Bookings, quoting your booking reference. The cancellation date is the day we receive your request. Cancellation charges depend on how many days before departure you cancel:",
        [...LEGAL.cancellationSlabs],
        `The advance: ${LEGAL.advanceRefundRule}`,
        `No-show: ${LEGAL.noShowRule}`,
      ],
    },
    {
      id: "non-refundable",
      heading: "Non-refundable components",
      body: ["Some parts of a trip cannot be refunded once booked, for example non-refundable hotel rates, airline tickets, festival-period bookings and permits. If your package includes such a component, we tell you before you pay and list it on your confirmation; its cost is deducted from any refund."],
    },
    {
      id: "balance",
      heading: "If the balance is not paid",
      body: [`The balance of a holiday package is due ${c.balanceDueDaysBeforeTrip} days before departure. If it is not paid by the due date after our reminders, we may cancel the booking, and it is treated as a cancellation by you on that date.`],
    },
    {
      id: "by-us",
      heading: "If we cancel",
      body: [
        "If we have to cancel your trip for reasons within our control, you receive a full refund of everything you paid, or you may choose an alternative trip of equal value.",
        "If the trip is cancelled because of events outside our control (force majeure), such as natural disasters, epidemics, government restrictions, war or civil unrest, we refund what suppliers refund to us, less any non-refundable costs already incurred, or offer you a credit or an alternative date.",
      ],
    },
    {
      id: "changes",
      heading: "Changes instead of cancelling",
      body: ["You may ask to change dates or travellers instead of cancelling. We tell you whether the change is possible and any cost before making it."],
    },
    {
      id: "refunds",
      heading: "How and when refunds are paid",
      body: [
        `Approved refunds are sent to the original payment method within ${LEGAL.refundDays} working days of the cancellation being confirmed. Your bank or card issuer may take a few more days to show it.`,
        "We send you a cancellation note showing the charges and the amount refunded, with any TCS collected on an international package shown as a separate line.",
      ],
    },
    {
      id: "contact",
      heading: "Questions",
      body: [`Contact us on ${LEGAL.phone} or ${LEGAL.email}, or our Grievance Officer as listed on the [Contact Us](/contact-us) page.`],
    },
  ];
  return <LegalPage eyebrow="Legal" title="Cancellation & Refund Policy" subtitle="How cancellations, changes and refunds work." updated={LEGAL.updated} sections={sections} />;
}
