import { Building2, Clock, Headset, Mail, MapPin, MessageCircle, Phone, Scale, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { LinkButton } from "@/components/ui/kit";
import { PageHeader } from "@/components/ui/page-header";
import { LEGAL } from "@/lib/legal";
import { SITE } from "@/lib/site";

export const metadata: Metadata = { title: "Get in touch", description: "Call, email or visit Raah. Traveller support." };

const CARDS: Array<{ icon: LucideIcon; title: string; lines: string[]; href?: string; cta?: string }> = [
  { icon: Phone, title: "Call us", lines: [SITE.phone], href: SITE.phoneHref, cta: "Dial our team" },
  { icon: Mail, title: "Email us", lines: [SITE.email], href: `mailto:${SITE.email}`, cta: "Write to us" },
  { icon: MessageCircle, title: "WhatsApp", lines: ["Chat with a consultant"], href: SITE.whatsappHref, cta: "Start a chat" },
  { icon: MapPin, title: "Corporate office", lines: [SITE.address] },
  { icon: Building2, title: "Registered office", lines: [SITE.legalName, SITE.registeredAddress, `CIN ${LEGAL.cin} · GSTIN ${LEGAL.gstin}`] },
  { icon: Clock, title: "Support hours", lines: [LEGAL.supportHours] },
  { icon: Scale, title: "Grievance Officer", lines: [LEGAL.grievanceOfficer, `Email: ${LEGAL.grievanceEmail}`, `Phone: ${LEGAL.grievancePhone}`] },
];

export default function ContactPage() {
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow="We answer the phone" title="Get in touch" subtitle="Questions about a booking, a trip you are planning or a payment? Reach us any of these ways." />
      <p className="mb-6 text-sm text-muted">Raah is a brand of {SITE.legalName}.</p>
      <div className="grid gap-5 sm:grid-cols-2">
        {CARDS.map((c) => (
          <section key={c.title} className="flex flex-col rounded-2xl border border-border bg-surface p-6 shadow-card">
            <span className="mb-4 flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary" aria-hidden>
              <c.icon className="size-6" />
            </span>
            <h2 className="text-lg font-bold">{c.title}</h2>
            {c.lines.map((l) => (
              <p key={l} className="mt-1 leading-6 text-foreground/75">{l}</p>
            ))}
            {c.href && c.cta && (
              <a href={c.href} target={c.href.startsWith("http") ? "_blank" : undefined} rel={c.href.startsWith("http") ? "noopener noreferrer" : undefined} className="mt-4 inline-block text-sm font-semibold text-primary-ink hover:underline">
                {c.cta} &rarr;
              </a>
            )}
          </section>
        ))}
      </div>
      <section className="mt-8 flex flex-col items-start gap-4 rounded-2xl bg-primary-soft p-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-surface text-primary" aria-hidden>
            <Headset className="size-6" />
          </span>
          <div>
            <h2 className="text-lg font-bold">Prefer we call you?</h2>
            <p className="mt-1 text-sm leading-6 text-foreground/75">Leave your number and a consultant will call you back about your trip.</p>
          </div>
        </div>
        <LinkButton href="/callback">Request a callback</LinkButton>
      </section>
      <p className="mt-6 text-sm text-muted">
        Looking for something else? See our <Link className="font-semibold text-primary-ink hover:underline" href="/faq">FAQ</Link>, or manage an existing booking under{" "}
        <Link className="font-semibold text-primary-ink hover:underline" href="/bookings">Manage a booking</Link>.
      </p>
    </div>
  );
}
