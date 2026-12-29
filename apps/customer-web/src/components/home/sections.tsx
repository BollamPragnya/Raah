import { ArrowRight, BadgeCheck, CalendarDays, MapPinned, PhoneCall, Users } from "lucide-react";
import Link from "next/link";
import { Photo } from "@/components/common/media";
import { cx } from "@/components/ui/kit";
import { rupees } from "@/lib/format";
import { serviceOn, type ServiceMap } from "@/lib/service-routes";
import type { HomeCard, HomeEvent, HomeFeed } from "@/types/home";
import { DestinationGallery } from "./destination-gallery";
import { TripFinder, type FinderOptions } from "./trip-finder";
import { Scroller } from "./interactive";
import { DestinationExplorer, IndiaStrips, MoodPicker, Postcard, TimePicker, TopFiveBoard } from "./pickers";
import { Section, SectionHeader, callbackHref, nightsLabel, shortDate } from "./ui";

const n = (v: number) => v.toLocaleString("en-IN");

export function Hero({ feed, finder, services }: { feed: HomeFeed; finder: FinderOptions | null; services?: ServiceMap }) {
  return (
    <>
      <DestinationGallery stops={feed.heroStops ?? []} />
      <div className="container-page booking-desk">
        <div className="desk-inner">
          <div>
            <h2>Plan a trip</h2>
            <Link href="/callback" className="inline-flex items-center gap-2 text-sm font-semibold text-primary">
              <PhoneCall size={15} aria-hidden /> Talk to a planner
            </Link>
          </div>
          <TripFinder options={finder} />
        </div>
      </div>
      <section className="container-page place-index" aria-label="Holiday ideas">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2>Where to next?</h2>
          <Link href={serviceOn(services, "destinations") ? "/destinations" : "/search?type=package"} className="inline-flex items-center gap-2 font-bold">
            Explore all <ArrowRight size={18} aria-hidden />
          </Link>
        </div>
        <div className="place-list">
          {[
            ["Maldives", "maldives-2"], ["Bali", "bali-2"], ["Switzerland", "switzerland-1"],
            ["Thailand", "thailand-1"], ["Goa", "goa-1"], ["Kerala", "kerala-1"],
          ].map(([name, file]) => (
            <Link key={name} href={"/search?type=package&q=" + encodeURIComponent(name)}>
              <span style={{ backgroundImage: "url(/images/holidays/" + file + ".webp)" }} />
              {name}
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}

/* Gate 01: start from a feeling, not a place. */
export function Feelings({ tabs }: { tabs: HomeFeed["moods"] }) {
  if (tabs.length === 0) return null;
  return (
    <Section id="feel-h">
      <SectionHeader gate={1} id="feel-h" eyebrow="Choose your travel mood" title="Find your" accent="travel style"  />
      <MoodPicker moods={tabs} />
    </Section>
  );
}

/* Gate 02: a ranked chart; the featured rank cycles like the boarding gates. */
export function TopFive({ cards }: { cards: HomeCard[] }) {
  if (cards.length < 3) return null;
  return (
    <Section tone="white" id="top-h">
      <SectionHeader gate={2} id="top-h" eyebrow="The chart" title="This month's" accent="top five" subtitle="Ranked by what travellers book and rate highest. Hover a rank to preview it, click to open it." />
      <TopFiveBoard cards={cards} />
    </Section>
  );
}

/* Gate 03: one destination, its places as a route of stops. */
export function Explorer({ tabs }: { tabs: HomeFeed["tripWorthy"] }) {
  if (tabs.length === 0) return null;
  return (
    <Section id="explore-h">
      <SectionHeader gate={3} id="explore-h" eyebrow="Stop by stop" title="One place," accent="many stops" subtitle="Choose a destination and walk its best places in order." />
      <DestinationExplorer tabs={tabs} />
    </Section>
  );
}

/* Gate 04: small-group trips drawn as wide tickets with their next date on the stub. */
/** "10-14 Dec 2026", or both sides in full when the dates straddle a month or a year. */
function eventDates(from: string, to: string): string {
  const a = new Date(`${from}T00:00:00Z`);
  const b = new Date(`${to}T00:00:00Z`);
  const month = (d: Date) => d.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" });
  if (a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth()) return `${a.getUTCDate()}-${b.getUTCDate()} ${month(b)} ${b.getUTCFullYear()}`;
  const side = (d: Date) => `${d.getUTCDate()} ${month(d)} ${d.getUTCFullYear()}`;
  return `${side(a)} - ${side(b)}`;
}

/** Events the admin featured. The whole section disappears when none are featured. */
export function Events({ events }: { events: HomeEvent[] }) {
  if (events.length === 0) return null;
  return (
    <Section tone="white" id="events-h">
      <SectionHeader
        gate={6}
        id="events-h"
        eyebrow="Events"
        title="The trips you plan"
        accent="a year ahead"
        subtitle="Festivals, concerts and shows, sold as one trip: your stay, transfers and entry arranged together."
        action={{ href: "/events", label: "All events" }}
      />
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {events.slice(0, 3).map((e) => (
          <Link
            key={e.key}
            href={e.href}
            className="group flex flex-col overflow-hidden rounded-3xl bg-surface shadow-card ring-1 ring-[var(--ink)]/5 transition duration-300 hover:-translate-y-0.5 hover:shadow-lift"
          >
            <div className="relative aspect-[4/5] overflow-hidden bg-surface-2">
              {e.image ? (
                <Photo media={e.image} seed={e.slug} className="size-full object-cover transition duration-500 group-hover:scale-105" />
              ) : null}
              {e.seatsNote && <span className="absolute left-3 top-3 rounded-full bg-[var(--ink)] px-3 py-1 text-xs font-bold text-white">{e.seatsNote}</span>}
            </div>
            <div className="flex flex-1 flex-col gap-1.5 p-5">
              <h3 className="text-lg font-extrabold leading-snug">{e.title}</h3>
              {e.tagline && <p className="text-sm font-semibold text-primary">{e.tagline}</p>}
              <p className="flex items-center gap-1.5 text-sm text-muted"><CalendarDays className="size-4 shrink-0" aria-hidden />{eventDates(e.startDate, e.endDate)}</p>
              {e.venue && <p className="flex items-center gap-1.5 text-sm text-muted"><MapPinned className="size-4 shrink-0" aria-hidden />{e.venue}</p>}
              <div className="mt-auto pt-3">
                <p className="flex flex-wrap items-baseline gap-2">
                  {e.originalPricePaise && e.originalPricePaise > e.priceFromPaise && <span className="text-sm text-muted line-through">{rupees(e.originalPricePaise)}</span>}
                  <span className="text-xl font-extrabold tracking-tight">{rupees(e.priceFromPaise)}</span>
                </p>
                {e.priceNote && <p className="text-xs text-muted">{e.priceNote}</p>}
              </div>
            </div>
          </Link>
        ))}
      </div>
    </Section>
  );
}

export function CrewTrips({ cards }: { cards: HomeCard[] }) {
  if (cards.length === 0) return null;
  return (
    <Section tone="white" id="crew-h">
      <SectionHeader gate={4} id="crew-h" eyebrow="Crew trips" title="Fly with a" accent="small crew" subtitle="Fixed dates, a handful of travellers and a trip leader who knows the road." action={{ href: "/search?type=package&tags=group", label: "Every crew trip" }} />
      <div className="grid gap-5 lg:grid-cols-2">
        {cards.slice(0, 4).map((c) => (
          <WideTicket key={c.key} card={c} />
        ))}
      </div>
    </Section>
  );
}

function WideTicket({ card }: { card: HomeCard }) {
  const dates = card.dates ?? (card.nextDeparture ? [card.nextDeparture] : []);
  const size = card.groupSize;
  const left = card.seatsLeft;
  const filled = size && left !== undefined ? Math.max(0, Math.min(1, (size - left) / size)) : 0;
  const fast = left !== undefined && size !== undefined && left <= Math.max(3, Math.round(size * 0.25));
  const facts = [size && `Max ${size} travellers`, card.leader && "Trip leader included", nightsLabel(card)].filter(Boolean) as string[];
  return (
    <article className="group grid grid-cols-1 overflow-hidden rounded-3xl bg-surface shadow-card ring-1 ring-[var(--ink)]/5 transition duration-300 hover:-translate-y-0.5 hover:shadow-lift sm:grid-cols-[170px_minmax(0,1fr)_150px]">
      <Link href={card.href} className="relative block aspect-[16/9] overflow-hidden sm:aspect-auto" aria-label={card.title}>
        <Photo media={card.image} seed={card.key} className="absolute inset-0 size-full transition-transform duration-700 group-hover:scale-105" />
      </Link>

      <div className="min-w-0 p-5">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--brass)]">{card.location}</p>
        <Link href={card.href} className="mt-1 block font-display text-xl font-extrabold leading-snug text-[var(--ink)] hover:text-[var(--brass)]">
          {card.title}
        </Link>
        {card.route && card.route.length > 0 && (
          <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px] font-medium text-[var(--ink)]/80">
            {card.route.slice(0, 3).map((r, i) => (
              <span key={r} className="inline-flex items-center gap-1.5">
                {i > 0 && <span aria-hidden className="size-1 rounded-full bg-[var(--brass)]" />}
                {r}
              </span>
            ))}
            {card.route.length > 3 && <span className="text-muted">+{card.route.length - 3}</span>}
          </p>
        )}
        {facts.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {facts.map((f) => (
              <li key={f} className="rounded-full bg-[var(--paper)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)]/75 ring-1 ring-[var(--ink)]/10">
                {f}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          {card.kind === "experience" && card.priceFromPaise !== undefined && (
            <p className="leading-tight">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-muted">From</span>
              <span className="font-display text-xl font-extrabold text-[var(--ink)]">{rupees(card.priceFromPaise)}</span>
              <span className="text-xs text-muted"> /person</span>
            </p>
          )}
          <Link href={callbackHref(card)} className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--brass)] hover:underline">
            Plan it with us <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </div>
      </div>

      <div className="relative flex flex-col justify-between gap-3 border-t-2 border-dashed border-[var(--ink)]/15 bg-[var(--paper)] p-4 sm:border-l-2 sm:border-t-0">
        <span aria-hidden className="absolute -left-3 -top-3 hidden size-6 rounded-full bg-[var(--paper)] ring-1 ring-[var(--ink)]/10 sm:block" />
        <span aria-hidden className="absolute -bottom-3 -left-3 hidden size-6 rounded-full bg-[var(--paper)] ring-1 ring-[var(--ink)]/10 sm:block" />
        <div>
          <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-muted">
            <CalendarDays className="size-3.5" aria-hidden /> Departs
          </p>
          {dates.length > 0 ? (
            <ul className="mt-2 flex flex-wrap gap-1.5 sm:flex-col">
              {dates.map((d, i) => (
                <li key={d}>
                  <Link href={`${card.href}#book`} className={cx("inline-flex rounded-lg px-2.5 py-1 font-mono text-xs font-bold transition", i === 0 ? "bg-[var(--brass)] text-white" : "bg-white text-[var(--ink)] ring-1 ring-[var(--ink)]/10 hover:ring-[var(--brass)]")}>
                    {shortDate(d)}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm font-semibold text-[var(--ink)]">On request</p>
          )}
        </div>
        {size !== undefined && left !== undefined && (
          <div>
            <p className="flex items-center justify-between text-[11px] font-semibold text-[var(--ink)]">
              <span className="inline-flex items-center gap-1">
                <Users className="size-3.5 text-[var(--brass)]" aria-hidden /> {left} of {size} left
              </span>
              {fast && <span className="text-[var(--brass)]">Filling fast</span>}
            </p>
            <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-[var(--ink)]/10">
              <span className="block h-full origin-left rounded-full bg-[var(--brass)]" style={{ transform: `scaleX(${Math.max(0.04, filled)})` }} />
            </span>
          </div>
        )}
      </div>
    </article>
  );
}

const TIME_LABEL: Record<string, string> = { short: "A long weekend", long: "A week or more", "visa-easy": "No visa queue" };
const TIME_ORDER = ["short", "long", "visa-easy"];

/* Gate 05: start from the time you have. */
export function TimeYouHave({ tabs }: { tabs: HomeFeed["plans"] }) {
  if (tabs.length === 0) return null;
  const ordered = [...tabs].sort((a, b) => TIME_ORDER.indexOf(a.key) - TIME_ORDER.indexOf(b.key)).map((t) => ({ ...t, label: TIME_LABEL[t.key] ?? t.label }));
  return (
    <Section id="time-h">
      <SectionHeader gate={5} id="time-h" eyebrow="Your calendar first" title="How much time" accent="do you have?" subtitle="Tell us the days off. We match the trip to them." />
      <TimePicker plans={ordered} />
    </Section>
  );
}

/* Gate 06: India as expanding strips. */
export function IndiaUnfolded({ cards }: { cards: HomeCard[] }) {
  if (cards.length < 3) return null;
  return (
    <Section tone="white" id="india-h">
      <SectionHeader gate={6} id="india-h" eyebrow="Domestic departures" title="India," accent="unfolded" subtitle="Hover a strip to open it." action={{ href: "/destinations?category=india", label: "All of India" }} />
      <IndiaStrips cards={cards} />
    </Section>
  );
}

/* Gate 07: destination postcards with details available at a glance. */
export function Postcards({ cards }: { cards: HomeCard[] }) {
  if (cards.length < 4) return null;
  return (
    <Section id="post-h">
      <SectionHeader gate={7} id="post-h" eyebrow="Wish you were here" title="Postcards from" accent="the places we go" subtitle="A few places to picture yourself. Find a trip that takes you there." />
      <Scroller label="Postcards" hint="Swipe to explore more places" itemClass="w-[86%] sm:w-[58%] lg:w-[calc((100%-3rem)/4)]">
        {cards.map((c) => (
          <Postcard key={c.key} card={c} />
        ))}
      </Scroller>
    </Section>
  );
}

/* Gate 08: ready-made trip collections, presented as an easy-to-scan editorial grid. */
export function Shelf({ banners }: { banners: HomeFeed["banners"] }) {
  if (banners.length === 0) return null;
  return (
    <Section tone="white" id="shelf-h">
      <SectionHeader gate={8} id="shelf-h" eyebrow="Packed by our crew" title="Ready-made" accent="itineraries" subtitle="Thoughtful collections to make choosing your next trip easier." action={{ href: "/search?type=package", label: "Browse all trips" }} />
      <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {banners.slice(0, 4).map((b) => (
          <li key={b.key} className="relative h-full">
            <span className="absolute left-5 top-4 z-10 inline-flex rounded-full bg-[var(--paper)] px-3 py-1 text-xs font-bold text-[var(--ink)] shadow-sm">{b.count} {b.count === 1 ? "trip" : "trips"}</span>
            <Link href={b.href} className="group relative isolate flex aspect-[4/5] h-full flex-col justify-end overflow-hidden rounded-3xl bg-foreground p-5 text-white shadow-card transition hover:-translate-y-1 hover:shadow-lift focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--brass)]">
              <Photo media={b.image} seed={b.key} className="absolute inset-0 -z-10 size-full transition-transform duration-700 group-hover:scale-105" />
              <span aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
              <span className="font-display text-2xl font-extrabold leading-tight">{b.title}</span>
              {b.description && <span className="mt-1 text-sm text-white/80">{b.description}</span>}
              <span className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-[var(--brass-light)]">
                View collection <ArrowRight className="size-4 transition group-hover:translate-x-1" aria-hidden />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/* The last word: a boarding call with a real phone number. */
export function FinalCall({ feed }: { feed: HomeFeed }) {
  const photos = [...feed.pictures, ...feed.india, ...feed.trending].slice(0, 3);
  const lead = photos[0];
  const support = photos[1];
  const destinations = feed.stats.destinations;
  return (
    <section className="container-page pb-8 pt-2 sm:pb-10 sm:pt-4">
      <div className="relative isolate grid grid-cols-1 overflow-hidden rounded-[2rem] bg-[var(--ink)] text-white shadow-[0_28px_80px_-38px_rgb(14_27_43/0.55)] lg:min-h-[390px] lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
        <div aria-hidden className="absolute -right-24 -top-24 -z-10 size-96 rounded-full bg-[var(--brass-light)]/20 blur-[100px]" />
        <div aria-hidden className="absolute inset-0 -z-10 opacity-[0.07] [background-image:radial-gradient(white_1px,transparent_1px)] [background-size:22px_22px]" />

        <div className="relative z-10 flex flex-col items-start justify-center px-6 py-10 sm:px-10 sm:py-12 lg:px-14 lg:py-14">
          <p className="inline-flex items-center gap-2 rounded-full border border-[var(--brass-light)]/30 bg-white/5 px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-[var(--brass-light)]">
            <span aria-hidden className="size-1.5 rounded-full bg-[var(--brass-light)] shadow-[0_0_12px_var(--brass-light)]" /> Final boarding call
          </p>
          <h2 className="mt-5 max-w-2xl font-display text-[2.6rem] font-black uppercase leading-[0.96] tracking-[-0.03em] sm:text-6xl">
            Your next trip is <span className="text-[var(--brass-light)]">one call</span> away.
          </h2>
          <p className="mt-4 max-w-lg text-base leading-relaxed text-white/75 sm:text-lg">
            Tell us where you want to go. {destinations > 0 ? `We can help you choose from ${n(destinations)} destinations,` : "We will help you find the right trip,"} with one all-in price and a real person to help plan it.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/callback" className="group inline-flex items-center gap-2 rounded-full bg-[var(--brass-light)] px-5 py-3 text-sm font-bold text-[var(--ink)] shadow-[0_8px_24px_-8px_rgb(227_189_118/0.65)] transition duration-300 hover:-translate-y-0.5 hover:bg-white hover:shadow-lg">
              <PhoneCall className="size-4" aria-hidden /> Talk to a consultant <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
            <Link href="/search?type=package" className="inline-flex items-center gap-2 rounded-full border border-white/25 px-5 py-3 text-sm font-semibold text-white/90 transition duration-300 hover:-translate-y-0.5 hover:border-white/60 hover:bg-white/10 hover:text-white">
              Browse every trip
            </Link>
          </div>
        </div>

        <div className="relative min-h-[260px] overflow-hidden px-6 pb-8 sm:min-h-[320px] sm:px-10 lg:min-h-0 lg:px-5 lg:py-8">
          <div aria-hidden className="absolute inset-x-6 inset-y-5 rounded-[2rem] border border-white/10 sm:inset-x-10 lg:inset-x-5" />
          <div className="absolute inset-x-10 bottom-8 top-4 sm:inset-x-16 sm:bottom-10 sm:top-8 lg:inset-x-12 lg:bottom-10 lg:top-10">
            <div className="absolute inset-0 rotate-[-5deg] overflow-hidden rounded-[1.6rem] border-[5px] border-white/90 shadow-[0_25px_55px_-22px_rgb(0_0_0/0.75)] transition duration-700 hover:rotate-[-2deg]">
              <Photo media={lead?.image} seed={lead?.key ?? "anytymfly-journey"} className="size-full transition-transform duration-700 hover:scale-105" />
              <span className="absolute inset-0 bg-gradient-to-t from-[var(--ink)]/75 via-transparent to-transparent" />
              <span className="absolute bottom-4 left-4 right-4 text-white">
                <span className="block font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-[var(--brass-light)]">Your next stop</span>
                <span className="mt-1 block truncate font-display text-xl font-extrabold sm:text-2xl">{lead?.title ?? "Somewhere unforgettable"}</span>
              </span>
            </div>
            <div className="absolute -right-3 -top-2 size-[34%] rotate-[7deg] overflow-hidden rounded-2xl border-4 border-white shadow-[0_18px_38px_-16px_rgb(0_0_0/0.7)] transition duration-500 hover:rotate-3 hover:scale-105 sm:-right-5 sm:-top-4">
              <Photo media={support?.image ?? photos[2]?.image} seed={support?.key ?? photos[2]?.key ?? "anytymfly-destination"} className="size-full" />
            </div>
            <div className="absolute -bottom-3 -left-4 flex items-center gap-2.5 rounded-2xl border border-[var(--ink)]/5 bg-white px-3 py-2.5 text-[var(--ink)] shadow-[0_14px_35px_-14px_rgb(0_0_0/0.55)] sm:-bottom-4 sm:left-0 sm:px-4 sm:py-3">
              <span className="grid size-9 place-items-center rounded-xl bg-[var(--brass-light)]/30 text-[var(--brass)]"><PhoneCall className="size-4" aria-hidden /></span>
              <span><span className="block text-[10px] font-bold uppercase tracking-wider text-muted">Real help, all the way</span><span className="block text-xs font-extrabold sm:text-sm">A person who picks up</span></span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* Shown when the API is unreachable: the page still offers search and a way to talk to us. */
export function HomeFallback() {
  return (
    <section className="container-page py-16 text-center">
      <MapPinned className="mx-auto size-10 text-accent" aria-hidden />
      <h2 className="mt-3 text-2xl font-bold">Our trips are loading slowly right now</h2>
      <p className="mt-2 text-muted">Search above, or talk to a consultant and we will plan it with you.</p>
      <Link href="/callback" className="mt-5 inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-white">
        <BadgeCheck className="size-4" aria-hidden /> Request a callback
      </Link>
    </section>
  );
}




