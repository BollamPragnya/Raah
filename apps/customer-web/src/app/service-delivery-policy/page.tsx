import type { Metadata } from "next";
import { LegalPage, type LegalSection } from "@/components/common/legal-page";
import { getCommerce } from "@/lib/commerce-server";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = { title: "Shipping & Delivery Policy", description: "How and when Raah delivers your booking confirmation, receipts, itinerary and vouchers." };

export default async function DeliveryPolicyPage() {
  const c = await getCommerce();
  const sections: LegalSection[] = [
    {
      id: "electronic",
      heading: "Everything is delivered electronically",
      body: ["We sell travel services, not physical goods, so nothing is shipped by post or courier. Your confirmation, receipts, invoice, itinerary and vouchers are sent by email and on WhatsApp to the contact details you give us. They are also always available to download from My Bookings after you sign in with your mobile number."],
    },
    {
      id: "when",
      heading: "What you receive and when",
      body: [
        [
          `Booking confirmation and payment receipt: within ${LEGAL.confirmationSlaHours} hours of your advance payment.`,
          `Balance reminder with a secure payment link: ${c.balanceDueDaysBeforeTrip} days before departure.`,
          "Receipt and tax invoice: as soon as the balance is paid.",
          `Final itinerary and hotel, transfer and activity vouchers (and any tickets): at least ${LEGAL.docsSlaDays} days before departure, once the trip is fully paid.`,
          "Trip reminder with our emergency contact number: one to two days before departure.",
          "Cancellation note with the refund amount and timeline: when a cancellation is confirmed.",
        ],
      ],
    },
    {
      id: "enquiry-only",
      heading: "Flights, hotels and cruise sailings",
      body: ["These are currently booked through our consultants. Tickets and vouchers are delivered the same way, by email and in My Bookings, as soon as the supplier issues them."],
    },
    {
      id: "not-received",
      heading: "If you have not received something",
      body: [`Check your spam folder and My Bookings first. If it is still missing, contact us on ${LEGAL.phone} or ${LEGAL.email} with your booking reference and we will resend it within ${LEGAL.resendSlaHours} hours.`],
    },
  ];
  return <LegalPage eyebrow="Legal" title="Shipping & Delivery Policy" subtitle="How your confirmation and travel documents reach you." updated={LEGAL.updated} sections={sections} />;
}
