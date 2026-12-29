import { ChevronDown } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { SITE } from "@/lib/site";

export const metadata: Metadata = { title: "FAQ", description: "Answers to common questions about booking, payments, cancellations, documents and support." };

const GROUPS: Array<{ title: string; items: Array<{ q: string; a: string }> }> = [
  {
    title: "Booking",
    items: [
      { q: "How do I book a holiday?", a: "Pick a holiday from Holidays, choose your dates and number of travellers, and continue to checkout. If you would rather talk it through, request a callback and a consultant will plan the trip with you." },
      { q: "Can I customise a package?", a: "Yes. Many holidays can be customised, for example by changing hotels, activities or the number of days. Use the customise option on the holiday page, or ask a consultant to adjust it for you." },
      { q: "When is my booking confirmed?", a: "Your booking is confirmed when you receive a written confirmation from us by email. Until then, prices and availability are not guaranteed." },
      { q: "Can I book for other people?", a: "Yes. Enter each traveller's name exactly as it appears on their passport or ID. You confirm you are allowed to book on their behalf." },
    ],
  },
  {
    title: "Prices and payments",
    items: [
      { q: "Do the prices include taxes?", a: "Prices are shown with applicable taxes included unless the page says something is extra. Anything not included, such as flights or optional activities, is listed under exclusions on the holiday page." },
      { q: "Why is a holiday shown in US dollars?", a: "Some international holidays show their listed price in USD. Bookings are billed in Indian rupees, and the rupee amount for your dates is confirmed in your quotation." },
      { q: "Which payment methods can I use?", a: "Our team will confirm the payment options with you when they call to complete your booking. We never store your full card details." },
      { q: "How do offers and coupons work?", a: "Bank offers apply automatically when you pay with an eligible card. Coupon codes are entered at checkout. Each offer has its own conditions, shown with it." },
    ],
  },
  {
    title: "Changes, cancellations and refunds",
    items: [
      { q: "How do I change or cancel a booking?", a: "Go to Manage a booking, or contact us by phone or email with your booking number. Please do it as early as possible, because charges usually grow as the travel date gets closer." },
      { q: "Will I get a refund if I cancel?", a: "That depends on the supplier's rules for what you booked. The cancellation terms are shown before you pay and in your confirmation. Some fares and rooms are non-refundable." },
      { q: "How long do refunds take?", a: "Once a refund is approved, we send it to your original payment method. Your bank or card issuer may take several working days to show it." },
    ],
  },
  {
    title: "Travel documents",
    items: [
      { q: "What documents do I need to travel?", a: "A valid passport (for international trips), any visa or permit the destination needs, and the tickets and vouchers we send you. Requirements change, so check the latest rules for your destination." },
      { q: "Can you help with a visa?", a: "We do not arrange visas. Please check the requirements with the embassy or the authority of the country you are visiting. The decision on a visa is made by that authority." },
    ],
  },
  {
    title: "Support",
    items: [
      { q: "How can I reach Raah?", a: `Call ${SITE.phone}, email ${SITE.email}, chat on WhatsApp or request a callback. You can also raise a support ticket from your account.` },
      { q: "Where is your office?", a: SITE.address },
      { q: "What if something goes wrong during my trip?", a: "Contact us straight away on the phone number in your confirmation or on WhatsApp. We will work with the supplier to put it right as quickly as we can." },
    ],
  },
];

export default function FaqPage() {
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow="Help" title="Frequently asked questions" subtitle="Quick answers about booking, payments, cancellations, documents and support." />
      <div className="space-y-10">
        {GROUPS.map((g) => (
          <section key={g.title} aria-labelledby={`faq-${g.title}`}>
            <h2 id={`faq-${g.title}`} className="mb-4 text-xl font-bold tracking-tight">{g.title}</h2>
            <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
              {g.items.map((item) => (
                <details key={item.q} className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-semibold marker:hidden hover:bg-primary-soft/50 [&::-webkit-details-marker]:hidden">
                    {item.q}
                    <ChevronDown className="size-5 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <p className="px-5 pb-5 leading-7 text-foreground/80">{item.a}</p>
                </details>
              ))}
            </div>
          </section>
        ))}
      </div>
      <aside className="mt-12 rounded-2xl bg-primary-soft p-6 text-sm leading-6">
        <p className="font-bold">Still need help?</p>
        <p className="mt-1">
          <Link className="font-semibold text-primary-ink hover:underline" href="/callback">Request a callback</Link>, call{" "}
          <a className="font-semibold text-primary-ink hover:underline" href={SITE.phoneHref}>{SITE.phone}</a> or read our{" "}
          <Link className="font-semibold text-primary-ink hover:underline" href="/terms-and-conditions">Terms &amp; Conditions</Link> and{" "}
          <Link className="font-semibold text-primary-ink hover:underline" href="/privacy-policy">Privacy Policy</Link>.
        </p>
      </aside>
    </div>
  );
}
