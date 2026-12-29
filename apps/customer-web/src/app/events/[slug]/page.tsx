import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CalendarDays, Check, Globe2, MapPin, MessageCircle, Moon, Ticket, X } from "lucide-react";
import { BookingWidget } from "@/components/common/booking-widget";
import { TrackEvent } from "@/components/common/analytics";
import { TripMedia } from "@/components/common/trip-media";
import { Photo } from "@/components/common/media";
import { MobileBookBar } from "@/components/common/mobile-book-bar";
import { Alert, Card, LinkButton } from "@/components/ui/kit";
import { rupees, textOf } from "@/lib/format";
import { publicGet } from "@/lib/public-api";
import { serviceChargePercent } from "@/lib/service-charge";
import type { EventDetail } from "@/types/api";

export async function generateMetadata({ params }: PageProps<"/events/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const e = await publicGet<EventDetail>(`events/${slug}`, 300);
  return { title: e?.title ?? "Event", description: e?.summary ?? e?.tagline ?? undefined };
}

/** "10-14 Dec 2026", or both sides in full when the dates straddle a month or a year. */
function dateRange(from: string, to: string): string {
  const a = new Date(`${from}T00:00:00Z`);
  const b = new Date(`${to}T00:00:00Z`);
  const month = (d: Date) => d.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" });
  if (a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth()) {
    return `${a.getUTCDate()}-${b.getUTCDate()} ${month(b)} ${b.getUTCFullYear()}`;
  }
  const side = (d: Date) => `${d.getUTCDate()} ${month(d)} ${d.getUTCFullYear()}`;
  return `${side(a)} - ${side(b)}`;
}

export default async function EventPage({ params }: PageProps<"/events/[slug]">) {
  const { slug } = await params;
  const e = await publicGet<EventDetail>(`events/${slug}`, 300);
  if (!e) notFound();
  // Every compulsory charge is named before checkout, not sprung at the payment step.
  const fee = await serviceChargePercent("EVENT", e.id, e.destination?.id);

  const callbackHref = `/callback?interest=${encodeURIComponent(e.title)}&type=event&id=${e.id}&url=${encodeURIComponent(`/events/${slug}`)}`;
  // With places set the real count is shown; otherwise whatever urgency line the admin typed.
  // With places set the real count speaks for itself; the typed urgency line is only a stand-in without them.
  const badge =
    e.soldOut ? "Sold out"
    : e.reason === "NOT_OPEN" ? "Opening soon"
    : e.seatsLeft !== null ? (e.seatsLeft <= 10 ? `Only ${e.seatsLeft} left` : null)
    : e.seatsNote;
  const closedNote =
    e.reason === "SOLD_OUT" ? "This event is sold out. Talk to us and we will tell you the moment a place frees up."
    : e.reason === "NOT_OPEN" ? `Bookings open on ${e.salesOpenAt ? new Date(e.salesOpenAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "a date we will announce"}.`
    : e.reason === "CLOSED" ? "Bookings for this event have closed."
    : null;

  return (
    <div className="container-page py-8 sm:py-10">
      <nav className="mb-5 flex flex-wrap items-center gap-2 text-sm text-muted" aria-label="Breadcrumb">
        <Link href="/" className="hover:text-foreground">Home</Link>
        <span aria-hidden>/</span>
        <Link href="/events" className="hover:text-foreground">Events</Link>
        <span aria-hidden>/</span>
        <span className="text-foreground">{e.title}</span>
      </nav>

      <div className="grid gap-8 pb-16 lg:grid-cols-[1fr_23rem] lg:pb-0">
        <article className="min-w-0 space-y-10">
          {/* The poster is a designed asset, so it is shown whole rather than cropped; the title sits under it. */}
          <header className="overflow-hidden rounded-[2rem] border border-border bg-surface shadow-card">
            {e.image?.url ? (
              <div className="relative flex max-h-[34rem] justify-center bg-[#0b1020] p-3 sm:p-5">
                {/* Catalogue media is served (and resized) by the CDN, so it uses Photo, not next/image. */}
                <Photo media={e.image} priority className="max-h-[32rem] w-auto rounded-xl object-contain" />
                {badge && <span className={`absolute left-5 top-5 rounded-full px-3 py-1 text-xs font-bold text-white shadow ${e.soldOut ? "bg-[var(--ink)]" : "bg-danger"}`}>{badge}</span>}
              </div>
            ) : (
              <div className="flex aspect-[16/9] items-center justify-center bg-surface-2 text-muted"><Ticket className="size-12" aria-hidden /></div>
            )}
            <div className="border-b border-border p-5 sm:p-7">
              <h1 className="text-2xl font-extrabold leading-tight sm:text-3xl">{e.title}</h1>
              {e.tagline && <p className="mt-1.5 text-sm font-semibold uppercase tracking-[0.14em] text-primary">{e.tagline}</p>}
            </div>

            <dl className="grid grid-cols-2 gap-px bg-border sm:grid-cols-4">
              <div className="bg-surface p-4">
                <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted"><CalendarDays className="size-3.5" aria-hidden />When</dt>
                <dd className="mt-1 font-bold">{dateRange(e.startDate, e.endDate)}</dd>
              </div>
              <div className="bg-surface p-4">
                <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted"><Moon className="size-3.5" aria-hidden />How long</dt>
                <dd className="mt-1 font-bold">{e.durationDays} days{e.durationNights > 0 && ` · ${e.durationNights} nights`}</dd>
              </div>
              <div className="bg-surface p-4">
                <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted"><MapPin className="size-3.5" aria-hidden />Where</dt>
                <dd className="mt-1 font-bold">{e.venue ?? e.destination.name}</dd>
              </div>
              <div className="bg-surface p-4">
                <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted"><Globe2 className="size-3.5" aria-hidden />Trip</dt>
                <dd className="mt-1 font-bold">{e.isInternational ? "International" : "In India"}</dd>
              </div>
            </dl>
          </header>

          {e.summary && <p className="text-lg leading-8 text-foreground/85">{e.summary}</p>}

          {e.days.length > 0 && (
            <section aria-labelledby="itinerary">
              <h2 id="itinerary" className="mb-5 text-2xl font-extrabold tracking-tight">Day by day</h2>
              <ol className="space-y-3">
                {e.days.map((d) => (
                  <li key={d.dayNumber} className="flex gap-4 rounded-xl border border-border bg-surface p-4">
                    <span className="flex size-12 shrink-0 flex-col items-center justify-center rounded-lg bg-primary-soft text-primary-ink">
                      <span className="text-[10px] font-bold uppercase leading-none">Day</span>
                      <strong className="text-lg leading-none">{d.dayNumber}</strong>
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-bold">{d.title}</h3>
                      {d.description && <p className="mt-1 whitespace-pre-line text-sm leading-6 text-muted">{d.description}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {textOf(e.description) && (
            <section>
              <h2 className="mb-3 text-2xl font-extrabold tracking-tight">About this event</h2>
              <p className="whitespace-pre-line leading-8 text-foreground/85">{textOf(e.description)}</p>
            </section>
          )}

          {(e.inclusions.length > 0 || e.exclusions.length > 0) && (
            <section className="grid gap-5 sm:grid-cols-2">
              {e.inclusions.length > 0 && (
                <Card className="p-6">
                  <h2 className="mb-3 text-lg font-extrabold">What is included</h2>
                  <ul className="space-y-2.5 text-sm">
                    {e.inclusions.map((i) => (
                      <li key={i} className="flex gap-2.5">
                        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-success-soft text-success" aria-hidden>
                          <Check className="size-3.5" strokeWidth={3} />
                        </span>
                        {i}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              {e.exclusions.length > 0 && (
                <Card className="p-6">
                  <h2 className="mb-3 text-lg font-extrabold">Not included</h2>
                  <ul className="space-y-2.5 text-sm text-muted">
                    {e.exclusions.map((i) => (
                      <li key={i} className="flex gap-2.5">
                        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-danger-soft text-danger" aria-hidden>
                          <X className="size-3.5" strokeWidth={3} />
                        </span>
                        {i}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
            </section>
          )}

          <TripMedia gallery={e.gallery} highlights={e.highlights} />
        </article>

        <TrackEvent name="view_item" props={{ item_type: "event", item_id: e.id, price_paise: e.basePricePaise }} />

        <aside id="book" className="scroll-mt-24 space-y-3 lg:sticky lg:top-24 lg:self-start">
          {e.bookable ? (
            <BookingWidget
              productType="EVENT"
              title={e.title}
              productId={e.id}
              basePricePaise={e.basePricePaise}
              priceLabel="From"
              priceNote={e.priceNote ?? "per person"}
              serviceChargePercent={fee}
              rooms={{ twinPaise: e.basePricePaise, singlePaise: e.singleSupplementPaise, triplePaise: e.tripleSharingPaise }}
              details={
                <p className="text-xs text-muted">
                  Fixed dates: <strong className="text-foreground">{dateRange(e.startDate, e.endDate)}</strong>
                  {e.seatsLeft !== null && <> · <strong className="text-foreground">{e.seatsLeft}</strong> place{e.seatsLeft === 1 ? "" : "s"} left</>}
                  {e.originalPricePaise && e.originalPricePaise > e.basePricePaise && (
                    <> · was <span className="line-through">{rupees(e.originalPricePaise)}</span></>
                  )}
                </p>
              }
            />
          ) : (
            <Card className="space-y-3 p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">From</p>
              <p className="text-3xl font-extrabold tracking-tight">{rupees(e.basePricePaise)}</p>
              {e.priceNote && <p className="text-xs text-muted">{e.priceNote}</p>}
              <Alert tone={e.soldOut ? "warning" : "info"}>{closedNote}</Alert>
            </Card>
          )}
          <LinkButton variant="secondary" href={callbackHref} className="w-full">
            <MessageCircle className="size-4 text-primary" aria-hidden /> Talk to an expert
          </LinkButton>
        </aside>

        <MobileBookBar fromPaise={e.basePricePaise} />
      </div>
    </div>
  );
}
