import { Check, MapPin, Minus } from "lucide-react";
import Link from "next/link";
import { Card } from "@/components/ui/kit";
import { date } from "@/lib/format";
import type { TripDetail as Trip } from "@/types/api";

const PATH: Record<string, string> = { PACKAGE: "/packages", EXPERIENCE: "/experiences", EVENT: "/events" };

function duration(t: Trip): string | null {
  if (!t.durationDays) return null;
  const nights = t.durationNights ?? t.durationDays - 1;
  return nights > 0 ? `${t.durationDays} days, ${nights} nights` : `${t.durationDays} day${t.durationDays === 1 ? "" : "s"}`;
}

/**
 * What the customer actually bought: where, how long, what is and is not included, and the day-by-day plan. Without
 * this the booking page shows a title and a price, which is not enough for someone who has just paid for a holiday.
 */
export function TripDetail({ trips }: { trips: Trip[] }) {
  if (!trips.length) return null;
  return (
    <>
      {trips.map((t) => {
        const href = t.slug && PATH[t.productType] ? `${PATH[t.productType]}/${t.slug}` : null;
        const when = t.departure ? (t.departure.endDate && t.departure.endDate !== t.departure.startDate ? `${date(t.departure.startDate)} to ${date(t.departure.endDate)}` : date(t.departure.startDate)) : null;
        // The venue often repeats the destination (an event in "Thailand" held at "Thailand"); say each thing once.
        const facts = [...new Set([when, duration(t), t.destination, t.venue].filter((f): f is string => !!f))];
        return (
          <Card key={t.productId} className="space-y-4 p-5">
            <div className="space-y-1.5">
              <h2 className="font-semibold">Your trip</h2>
              {t.summary && <p className="text-sm leading-6 text-muted">{t.summary}</p>}
              {facts.length > 0 && (
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-sm">
                  <MapPin className="size-4 shrink-0 text-primary" aria-hidden />
                  {facts.map((f, i) => (
                    <span key={i} className="text-foreground/80">
                      {i > 0 && <span className="mx-1.5 text-muted">·</span>}
                      {f}
                    </span>
                  ))}
                </p>
              )}
            </div>

            {t.days.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-semibold">Day by day</h3>
                <ol className="space-y-2.5">
                  {t.days.map((d) => (
                    <li key={d.dayNumber} className="flex gap-3">
                      <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-bold text-primary-ink">{d.dayNumber}</span>
                      <div className="min-w-0">
                        {d.title && <p className="text-sm font-medium">{d.title}</p>}
                        {d.description && <p className="text-sm leading-6 text-muted">{d.description}</p>}
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {(t.inclusions.length > 0 || t.exclusions.length > 0) && (
              <div className="grid gap-4 sm:grid-cols-2">
                {t.inclusions.length > 0 && (
                  <div>
                    <h3 className="mb-1.5 text-sm font-semibold">What is included</h3>
                    <ul className="space-y-1">
                      {t.inclusions.map((x, i) => (
                        <li key={i} className="flex gap-2 text-sm leading-6">
                          <Check className="mt-1 size-3.5 shrink-0 text-success" aria-hidden />
                          <span>{x}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {t.exclusions.length > 0 && (
                  <div>
                    {/* Shown as plainly as the inclusions: a surprise cost at the destination is the usual complaint. */}
                    <h3 className="mb-1.5 text-sm font-semibold">Not included</h3>
                    <ul className="space-y-1">
                      {t.exclusions.map((x, i) => (
                        <li key={i} className="flex gap-2 text-sm leading-6 text-muted">
                          <Minus className="mt-1.5 size-3 shrink-0" aria-hidden />
                          <span>{x}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {href && (
              <Link href={href} className="inline-block text-sm font-semibold text-primary hover:underline">
                See the full trip page
              </Link>
            )}
          </Card>
        );
      })}
    </>
  );
}
