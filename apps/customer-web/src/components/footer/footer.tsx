import { CalendarCheck, ChevronRight, Gift, Mail, MapPin, MessageCircle, Phone, PlaneTakeoff, ShieldCheck, Star, Ticket, TreePalm, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { SocialIcon } from "@/components/footer/social-icons";
import { Logo } from "@/components/ui/logo";
import { linkVisible, serviceOn, type ServiceMap } from "@/lib/service-routes";
import { siteFor, type Brand } from "@/lib/brand";
import type { HomeMenu } from "@/types/home";

type FooterLink = { href: string; label: string; icon: LucideIcon; external?: boolean };

const EXPLORE: FooterLink[] = [
  { href: "/search?type=package", label: "All holidays", icon: TreePalm },
  { href: "/trip-match", label: "Trip planner", icon: PlaneTakeoff },
  { href: "/search?type=experience", label: "Things to do", icon: Star },
  { href: "/destinations", label: "Places", icon: MapPin },
  { href: "/events", label: "Events", icon: Ticket },
  { href: "/offers", label: "Offers", icon: Gift },
];

const HELP: FooterLink[] = [
  { href: "/callback", label: "Arrange a call", icon: Phone },
  { href: "/support", label: "Help centre", icon: Ticket },
  { href: "/bookings", label: "My reservations", icon: CalendarCheck },
];


const badge = "grid shrink-0 place-items-center rounded-full bg-primary/10 text-primary";

function Heading({ children }: { children: string }) {
  return (
    <>
      <p className="text-lg font-extrabold tracking-tight text-[var(--ink)]">{children}</p>
      <span aria-hidden className="mb-3 mt-2 block h-1 w-10 rounded-full bg-primary" />
    </>
  );
}

/** Four compact columns: about, explore (in two short lists), help and contact, divided by thin rules, closed by one bar with the legal links and copyright. */
/** What a partner's site offers, in words, from the services its plan includes (everything when none are limited). */
const OFFER_WORDS: Array<[string, string]> = [["holidays", "holiday packages"], ["experiences", "experiences"]];
function offered(services?: ServiceMap): string {
  const words = OFFER_WORDS.filter(([k]) => serviceOn(services, k)).map(([, w]) => w);
  if (words.length === 0 || words.length === OFFER_WORDS.length) return "holiday packages and customized travel";
  return words.length === 1 ? words[0]! : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

export function Footer({ services, brand }: { menu?: HomeMenu; services?: ServiceMap; brand?: Brand | null }) {
  const site = siteFor(brand);
  const CONTACT = ([
    site.phone && site.phoneHref ? { href: site.phoneHref, label: site.phone, icon: Phone, external: true } : null,
    site.email ? { href: `mailto:${site.email}`, label: site.email, icon: Mail, external: true } : null,
    site.whatsappHref ? { href: site.whatsappHref, label: "Chat on WhatsApp", icon: MessageCircle, external: true } : null,
  ] as Array<FooterLink | null>).filter((x): x is FooterLink => x !== null);
  const legal = [
    { label: "About Us", href: "/about-us" },
    { label: "Terms & Conditions", href: "/terms-and-conditions" },
    { label: "Privacy Policy", href: "/privacy-policy" },
    { label: "Cancellation & Refund Policy", href: "/refund-and-cancellation-policy" },
    { label: "Shipping & Delivery Policy", href: "/service-delivery-policy" },
    { label: "Pricing", href: "/pricing" },
    { label: "Contact Us", href: "/contact-us" },
    { label: "FAQ", href: "/faq" },
  ];
  const rowClass = "group flex items-center gap-2.5 text-sm text-[var(--ink)]/75 transition-colors hover:text-primary";

  const linkList = (links: FooterLink[], twoColumns = false) => (
    <ul className={twoColumns ? "grid grid-cols-2 gap-x-4 gap-y-0.5" : "space-y-0.5"}>
      {links.map((l) => (
        <li key={l.href + l.label}>
          <Link prefetch={false} href={l.href} className={`${rowClass} py-1`}>
            <span className={`${badge} size-7`}><l.icon className="size-3.5" aria-hidden /></span>
            <span className="flex-1">{l.label}</span>
            {!twoColumns && <ChevronRight className="size-4 text-[var(--ink)]/30 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />}
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <footer className="relative mt-16 border-t border-border bg-primary-soft">
      <div className="container-page relative grid gap-x-0 gap-y-8 py-8 sm:grid-cols-2 lg:grid-cols-[1.2fr_1.3fr_0.9fr_1.1fr]">
        <div className="max-w-md space-y-3 lg:pr-8">
          <Link href="/" aria-label={`${site.name} home`} className="inline-block">
            <Logo />
          </Link>
          <h2 className="text-lg font-extrabold tracking-tight text-[var(--ink)]">About {brand ? site.name : "Raah"}</h2>
          <p className="text-sm leading-6 text-[var(--ink)]/70">{brand ? (brand.description || `${site.name} makes it easy to book ${offered(services)} – all in one place, with clear pricing and a real person to help.`) : "Easy access to holiday packages and customized travel solutions – all in one place. Raah focuses on competitive pricing, reliable service, and hassle-free travel experiences for individuals, families, couples, and groups."}</p>
          <p className="inline-flex items-center gap-2 rounded-full bg-success/10 px-3.5 py-2 text-[13px] font-medium text-success">
            <ShieldCheck className="size-4" strokeWidth={1.75} aria-hidden /> Secure payments, taxes shown up front
          </p>
        </div>

        <nav aria-label="Start exploring" className="lg:border-l lg:border-[var(--ink)]/10 lg:px-8">
          {serviceOn(services, "holidays") ? (
            <h2 className="mb-4">
              <Link href="/search?type=package" className="inline-flex items-center gap-3 rounded-full bg-primary px-5 py-3 text-base font-bold text-white hover:bg-primary-hover">
                <TreePalm size={20} aria-hidden /> Trip finder <ChevronRight size={18} aria-hidden />
              </Link>
            </h2>
          ) : <Heading>Travel With Us</Heading>}
          {linkList(EXPLORE.filter((l) => linkVisible(services, l.href)), true)}
        </nav>

        <nav aria-label="Help" className="lg:border-l lg:border-[var(--ink)]/10 lg:px-8">
          <Heading>Help</Heading>
          {linkList(HELP)}
        </nav>

        <div className="lg:border-l lg:border-[var(--ink)]/10 lg:pl-8">
          <Heading>Contact Information</Heading>
          <ul className="space-y-2">
            {CONTACT.map((l) => (
              <li key={l.label}>
                <a href={l.href} target={l.href.startsWith("http") ? "_blank" : undefined} rel={l.href.startsWith("http") ? "noopener noreferrer" : undefined} className={rowClass}>
                  <span className={`${badge} size-8`}><l.icon className="size-4" aria-hidden /></span>
                  {l.label}
                </a>
              </li>
            ))}
            {site.address && (
              <li className="flex items-start gap-2.5 text-sm leading-5 text-[var(--ink)]/75">
                <span className={`${badge} size-8`}><MapPin className="size-4" aria-hidden /></span>
                <span className="pt-0.5 font-semibold">{site.address}</span>
              </li>
            )}
          </ul>
          {site.social.length > 0 && (
            <div className="mt-4 flex items-center gap-2.5">
              {site.social.map((s) => (
                <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer" aria-label={`${site.name} on ${s.label}`} className={`${badge} size-9 transition-colors hover:bg-primary hover:text-white`}>
                  <SocialIcon label={s.label} className="size-[18px]" />
                </a>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* One bottom bar: policy links and copyright in a centred stack. */}
      <div className="relative border-t border-[var(--ink)]/10 bg-white text-[var(--ink)]/75">
        <div className="container-page flex flex-col items-center gap-2 py-3 text-center">
          {/* Each link is 24px tall (the minimum comfortable tap target); the nav's -my-1 gives back most of the height that adds on a single line. */}
          <nav aria-label="Legal" className="-my-1 flex flex-wrap items-center justify-center">
            {legal.map((l) => (
              <Link key={l.label} prefetch={false} href={l.href} className="inline-flex min-h-[24px] items-center border-[var(--ink)]/15 px-3 text-[10.5px] font-medium leading-4 text-[var(--ink)]/75 transition-colors hover:text-primary sm:px-3.5 [&:not(:last-child)]:border-r">
                {l.label}
              </Link>
            ))}
          </nav>
          <p className="w-full border-t border-[var(--ink)]/10 pt-2 text-[10px] font-bold text-[var(--ink)]/65">&copy; {new Date().getFullYear()} {site.legalLine}. All rights reserved.{brand && <> Powered by Raah.</>}</p>
        </div>
      </div>
    </footer>
  );
}
