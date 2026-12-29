import type { Metadata } from "next";
import { LegalPage, type LegalSection } from "@/components/common/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = { title: "Privacy Policy", description: "What personal information Raah collects, why, and how it is protected." };

const SECTIONS: LegalSection[] = [
  {
    id: "who",
    heading: "Who is responsible for your data",
    body: [`${LEGAL.legalName} ("${LEGAL.brand}", "we"), ${LEGAL.registeredAddress}, decides how your personal data is used when you use our website or book with us. This policy explains what we collect, why, and the choices you have.`],
  },
  {
    id: "what",
    heading: "What we collect",
    body: [
      [
        "Contact details: name, mobile number and email, when you request a call back, sign in or book.",
        "Trip details: destinations, dates, number of travellers, budget and preferences you share with us or our consultants.",
        "Traveller details needed for a booking: names, dates of birth, and passport details for international trips.",
        "PAN, for international holiday packages, because the law requires us to collect tax at source (TCS) against it.",
        "Payment records: amounts, dates and the payment reference. Card, UPI and bank details are handled securely by our payment processor. We never see or store your full card number or CVV.",
        "Website usage: pages visited and device information, collected with cookies only as described in our cookie banner.",
      ],
    ],
  },
  {
    id: "why",
    heading: "Why we use it",
    body: [
      [
        "To answer your enquiries and call you back, as you asked when you gave consent.",
        "To book and manage your trip with hotels and other suppliers, and send you confirmations, vouchers and reminders.",
        "To take payments and issue invoices, and to meet tax and legal obligations (including GST and TCS).",
        "To prevent fraud and keep our website secure.",
        "To send offers, only if you agreed to receive them. You can opt out at any time.",
      ],
    ],
  },
  {
    id: "sharing",
    heading: "Who we share it with",
    body: [
      [
        "Hotels, transport and activity providers that deliver your trip: only what they need for your booking.",
        "Payment processors, to process your payments.",
        "Service providers that send our SMS, email and WhatsApp messages and host our systems, under contracts that protect your data.",
        "Government authorities where the law requires it.",
      ],
      "We do not sell your personal data.",
    ],
  },
  {
    id: "retention",
    heading: "How long we keep it",
    body: [`We keep booking, payment and tax records for ${LEGAL.dataRetention}, or longer where the law requires. Enquiries that did not lead to a booking are deleted or anonymised after that period unless you ask us to keep them.`],
  },
  {
    id: "security",
    heading: "How we protect it",
    body: ["Our website uses HTTPS. Sensitive details such as passport numbers and PAN are stored encrypted, documents are kept in private storage and shared only through short-lived links, and staff access is limited to what their role needs."],
  },
  {
    id: "rights",
    heading: "Your choices and rights",
    body: ["You can ask to see, correct or delete your personal data, or withdraw consent for calls and marketing, by contacting us at the details below. Some records must be kept for legal reasons even if you ask us to delete them; we will tell you if that applies."],
  },
  {
    id: "contact",
    heading: "Contact and grievances",
    body: [
      "For any question or complaint about your personal data, contact our Grievance Officer:",
      [`${LEGAL.grievanceOfficer}`, LEGAL.legalName, `Registered office: ${LEGAL.registeredAddress}`, `Email: ${LEGAL.grievanceEmail}`, `Phone: ${LEGAL.grievancePhone}`],
    ],
  },
];

export default function PrivacyPage() {
  return <LegalPage eyebrow="Legal" title="Privacy Policy" subtitle="What we collect, why, and how we protect it." updated={LEGAL.updated} sections={SECTIONS} />;
}
