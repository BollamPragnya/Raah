import { ArrowRight, BadgePercent, BedDouble, Bus, CarFront, CarTaxiFront, Compass, MapPin, Newspaper, Phone, Plane, ShieldCheck, Ship, Ticket, UserRoundCheck, Wallet, type LucideIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { serviceOn, type ServiceMap } from "@/lib/service-routes";

interface Card { key: string; href: string; label: string; text: string; icon: LucideIcon; image?: string }

/** Main services, shown as large cards, each with its own photo where there is one. Keys match Services & access. */
const MAIN: Card[] = [
  { key: "experiences", href: "/search?type=experience", label: "Experiences", text: "Treks, day trips and outings", icon: Compass, image: "/images/experiences-banner.webp" },
];

/** Smaller extras, shown as a row of links under the main cards. */
const EXTRAS: Card[] = [
  { key: "events", href: "/events", label: "Events", text: "Tickets and experiences", icon: Ticket },
  { key: "destinations", href: "/destinations", label: "Destinations", text: "Ideas for where to go next", icon: MapPin },
  { key: "offers", href: "/offers", label: "Offers", text: "Current deals and discounts", icon: BadgePercent },
];

const TRUST = [
  { icon: Wallet, title: "Clear prices", text: "The price you see includes taxes. No surprises at the end." },
  { icon: UserRoundCheck, title: "A real person to help", text: "Ask for a callback and someone will call you back to plan it." },
  { icon: ShieldCheck, title: "Safe payments", text: "Pay online through a secure payment partner." },
];

/** What kind of business the plan describes, from the services it includes. It sets the headline and the banner photo. */
type Theme = { heading: string; hero: string[]; position: string };
const GROUPS: Array<{ keys: string[]; theme: Theme }> = [
  { keys: ["experiences"], theme: { heading: "Adventures worth waking up for.", hero: ["experiences"], position: "object-center" } },
];
const MIXED: Theme = { heading: "Everything for your trip, in one place.", hero: ["experiences"], position: "object-[72%_center]" };

const words = (labels: string[]): string => (labels.length <= 1 ? (labels[0] ?? "") : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`);

/**
 * The home page of a site whose plan has no holiday packages (the regular home page is built from those). It is put
 * together from whatever the plan does include: the headline and the banner photo follow the kind of business
 * (ground transport, flights and stays, cruises, experiences, or a mix), and a card is shown for each service.
 */
export function ServiceHome({ name, services, phoneHref }: { name: string; services: ServiceMap; phoneHref?: string | null }) {
  const main = MAIN.filter((c) => serviceOn(services, c.key));
  const extras = EXTRAS.filter((c) => serviceOn(services, c.key));
  const active = GROUPS.filter((g) => g.keys.some((k) => main.some((c) => c.key === k)));
  const theme = active.length === 1 ? active[0]!.theme : MIXED;
  const hero = theme.hero.map((k) => main.find((c) => c.key === k)?.image).find(Boolean) ?? main.find((c) => c.image)?.image;
  const offered = words(main.map((c) => c.label.toLowerCase()));

  return (
    <div className="container-page space-y-14 py-8 sm:py-12">
      <section className="relative isolate overflow-hidden rounded-[2rem] bg-[var(--ink)] text-white shadow-lift">
        {hero && <Image src={hero} alt="" fill priority sizes="(min-width: 1536px) 1536px, 100vw" className={`-z-20 object-cover ${theme.position}`} />}
        <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgb(8_16_30/0.88)_0%,rgb(8_16_30/0.62)_45%,rgb(8_16_30/0.12)_100%)]" />
        <div className="max-w-2xl px-7 py-16 sm:px-12 sm:py-24">
          <p className="text-xs font-bold uppercase tracking-[0.24em] text-white/75">Book with {name}</p>
          <h1 className="mt-4 text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-6xl">{theme.heading}</h1>
          {offered && <p className="mt-5 max-w-xl text-lg leading-8 text-white/85">Book {offered} with clear prices and a real person to help whenever you need one.</p>}
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link href="/callback" className="inline-flex h-13 items-center gap-2 rounded-full bg-white px-7 py-3.5 text-sm font-bold uppercase tracking-wide text-[var(--ink)] shadow-card transition hover:bg-white/90">
              Request a callback <ArrowRight className="size-4" aria-hidden />
            </Link>
            {phoneHref && (
              <a href={phoneHref} className="inline-flex items-center gap-2 rounded-full border border-white/40 px-7 py-3.5 text-sm font-semibold text-white backdrop-blur-sm transition hover:bg-white/15">
                <Phone className="size-4" aria-hidden /> Call us
              </a>
            )}
          </div>
        </div>
      </section>

      {main.length > 0 && (
        <section aria-labelledby="services-title">
          <div className="mb-6">
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-[var(--brass)]">What we offer</p>
            <h2 id="services-title" className="mt-1.5 text-3xl font-extrabold tracking-tight text-[var(--ink)]">Pick a service to start</h2>
          </div>
          <ul className={`grid gap-5 ${main.length === 1 ? "" : main.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3"}`}>
            {main.map(({ key, href, label, text, icon: Icon, image }) => (
              <li key={key}>
                <Link href={href} className="group relative isolate flex min-h-[260px] flex-col justify-end overflow-hidden rounded-3xl bg-[var(--ink)] p-6 text-white shadow-card ring-1 ring-black/5 transition duration-300 hover:-translate-y-1 hover:shadow-lift">
                  {image ? (
                    <Image src={image} alt="" fill sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" className="-z-20 object-cover transition duration-500 group-hover:scale-105" />
                  ) : (
                    <Icon aria-hidden className="absolute -right-4 -top-4 -z-10 size-40 text-white/10 transition duration-500 group-hover:scale-110" strokeWidth={1.25} />
                  )}
                  <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
                  <span className="mb-auto grid size-12 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur-sm"><Icon className="size-6" aria-hidden /></span>
                  <h3 className="mt-10 text-2xl font-extrabold tracking-tight">{label}</h3>
                  <p className="mt-1 text-sm text-white/80">{text}</p>
                  <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-bold">Book now <ArrowRight className="size-4 transition group-hover:translate-x-1" aria-hidden /></span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {extras.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {extras.map(({ key, href, label, text, icon: Icon }) => (
            <li key={key}>
              <Link href={href} className="group flex h-full items-center gap-3.5 rounded-2xl border border-[var(--ink)]/10 bg-white p-4 transition hover:border-[var(--brass)]/50 hover:shadow-card">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--paper)] text-[var(--brass)]"><Icon className="size-5" aria-hidden /></span>
                <span className="min-w-0 flex-1"><b className="block text-[15px] font-bold text-[var(--ink)]">{label}</b><span className="block truncate text-[13px] text-[var(--ink)]/65">{text}</span></span>
                <ArrowRight className="size-4 shrink-0 text-[var(--ink)]/30 transition group-hover:translate-x-0.5 group-hover:text-[var(--brass)]" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}

      <section aria-label="Why book with us" className="grid gap-6 rounded-3xl bg-[var(--paper)] p-7 sm:grid-cols-3 sm:p-9">
        {TRUST.map(({ icon: Icon, title, text }) => (
          <div key={title} className="flex items-start gap-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white text-[var(--brass)] shadow-card"><Icon className="size-6" aria-hidden /></span>
            <div><h3 className="text-base font-bold text-[var(--ink)]">{title}</h3><p className="mt-1 text-sm leading-6 text-[var(--ink)]/70">{text}</p></div>
          </div>
        ))}
      </section>

      <section className="flex flex-wrap items-center justify-between gap-6 rounded-3xl bg-[var(--ink)] px-7 py-9 text-white sm:px-12">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Not sure what you need?</h2>
          <p className="mt-1.5 max-w-xl text-white/75">Tell us where you are going and we will call you back to help plan it.</p>
        </div>
        <Link href="/callback" className="inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 text-sm font-bold uppercase tracking-wide text-[var(--ink)] transition hover:bg-white/90">
          Request a callback <ArrowRight className="size-4" aria-hidden />
        </Link>
      </section>
    </div>
  );
}
