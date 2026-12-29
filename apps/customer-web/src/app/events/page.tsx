import "@/components/common/travel-intro.css";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, BedDouble, Drama, Guitar, Music2, CalendarDays, CarFront, MapPin, Moon, Ticket } from "lucide-react";
import { Photo } from "@/components/common/media";
import { ServiceOffers } from "@/components/offers/service-offers";
import { publicGet } from "@/lib/public-api";
import { rupees } from "@/lib/format";
import type { EventSummary } from "@/types/api";

export const metadata: Metadata = {
  title: "Events",
  description: "Festivals, concerts and shows abroad and in India, sold as one trip: stay, transfers and entry together.",
};

/** "10-14 Dec 2026", or "28 Dec 2026 - 2 Jan 2027" when the dates straddle a month or a year. */
function dateRange(from: string, to: string): string {
  const a = new Date(`${from}T00:00:00Z`);
  const b = new Date(`${to}T00:00:00Z`);
  const month = (d: Date) => d.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" });
  const day = (d: Date) => d.getUTCDate();
  if (from === to) return `${day(a)} ${month(a)} ${a.getUTCFullYear()}`;
  if (a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth()) {
    return `${day(a)}-${day(b)} ${month(b)} ${b.getUTCFullYear()}`;
  }
  const side = (d: Date) => `${day(d)} ${month(d)} ${d.getUTCFullYear()}`;
  return `${side(a)} - ${side(b)}`;
}

/** What the corner badge says: the real count when places are set, otherwise whatever the admin typed. */
function badgeOf(e: EventSummary): string | null {
  if (e.soldOut) return "Sold out";
  if (e.reason === "NOT_OPEN") return "Opening soon";
  // With places set the real count speaks for itself; the typed line is only a stand-in without them.
  if (e.seatsLeft !== null) return e.seatsLeft <= 10 ? `Only ${e.seatsLeft} left` : null;
  return e.seatsNote;
}

export default async function EventsPage() {
  const events = await publicGet<EventSummary[]>("events", 300);
  const hasEvents = !!events?.length;
  return (
    <div className="travel-calendar">
      <header className="travel-intro">
        <div className="travel-copy">
          <p className="travel-eyebrow"><Ticket size={19} aria-hidden /> Event travel</p>
          <h1>Concerts &amp; <span>festivals</span></h1>
          <p className="travel-summary">From a single night on tour to a weekend at a festival, we arrange your tickets, hotel and transfers together.</p>
          <Link className="travel-action" href={hasEvents ? "#lineup" : "/callback?interest=Events"}>
            {hasEvents ? "See upcoming events" : "Plan my trip"} <ArrowRight size={18} aria-hidden />
          </Link>
        </div>
        <div className="travel-ticket">
          <div className="travel-photo">
            <Image src="/images/events/tomorrowland-thailand-2026-finale.jpg" fill priority unoptimized alt="Fireworks above an outdoor festival stage" />
          </div>
          <ul aria-label="Included in event trips">
            <li><Ticket aria-hidden />Entry ticket</li>
            <li><BedDouble aria-hidden />Hotel stay</li>
            <li><CarFront aria-hidden />Transfers</li>
          </ul>
        </div>
      </header>

      {!hasEvents ? (
        <section className="travel-options">
          <h2>What would you travel for?</h2>
          <p>{events ? "No events are on sale right now. Choose an interest and request a call when bookings open." : "The calendar is unavailable. Choose an interest to speak with a travel planner."}</p>
          <div>
            {[
              { icon: Guitar, title: "Concerts", interest: "Concert trips" },
              { icon: Music2, title: "Music festivals", interest: "Music festivals" },
              { icon: Drama, title: "Theatre & shows", interest: "Theatre and shows" },
            ].map(({ icon: Icon, title, interest }) => (
              <Link key={title} href={`/callback?interest=${encodeURIComponent(interest)}`}>
                <Icon aria-hidden />{title}<ArrowUpRight aria-hidden />
              </Link>
            ))}
          </div>
        </section>
      ) : (
        <section id="lineup" className="scroll-mt-32">
          <h2 className="mb-6 text-3xl">Upcoming events</h2>
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {events.map((e) => (
              <li key={e.id}>
                <Link
                  href={`/events/${e.slug}`}
                  className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-card transition hover:-translate-y-0.5 hover:shadow-lg"
                >
                  <div className="relative aspect-[4/5] overflow-hidden bg-surface-2">
                    {/* Catalogue media is served (and resized) by the CDN, so it uses Photo, not next/image. */}
                    <Photo media={e.image} seed={e.slug} className="size-full object-cover transition duration-500 group-hover:scale-105" />
                    {badgeOf(e) && (
                      <span className={`absolute left-3 top-3 rounded-full px-3 py-1 text-xs font-bold text-white shadow ${e.soldOut ? "bg-[var(--ink)]" : "bg-danger"}`}>{badgeOf(e)}</span>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col gap-2 p-5">
                    <h3 className="text-xl font-bold leading-snug">{e.title}</h3>
                    {e.tagline && <p className="text-sm font-semibold text-primary">{e.tagline}</p>}

                    <p className="flex items-center gap-1.5 text-sm text-muted">
                      <CalendarDays className="size-4 shrink-0" aria-hidden />
                      {dateRange(e.startDate, e.endDate)}
                    </p>
                    {e.venue && (
                      <p className="flex items-center gap-1.5 text-sm text-muted">
                        <MapPin className="size-4 shrink-0" aria-hidden />
                        {e.venue}
                      </p>
                    )}
                    <p className="flex items-center gap-1.5 text-sm text-muted">
                      <Moon className="size-4 shrink-0" aria-hidden />
                      {e.durationDays} days
                      {e.durationNights > 0 && ` · ${e.durationNights} nights`}
                    </p>

                    <div className="mt-auto pt-3">
                      <p className="flex flex-wrap items-baseline gap-2">
                        {e.originalPricePaise && e.originalPricePaise > e.basePricePaise && (
                          <span className="text-sm text-muted line-through">{rupees(e.originalPricePaise)}</span>
                        )}
                        <span className="text-2xl font-extrabold tracking-tight">{rupees(e.basePricePaise)}</span>
                      </p>
                      {e.priceNote && <p className="text-xs text-muted">{e.priceNote}</p>}
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mt-10 empty:hidden">
        <ServiceOffers service="events" />
      </div>
    </div>
  );
}
