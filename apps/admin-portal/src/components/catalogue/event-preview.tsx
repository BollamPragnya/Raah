"use client";
import { CalendarDays, MapPin, Ticket } from "lucide-react";
import { Card } from "@/components/ui/kit";
import { rupees } from "@/lib/format";
import type { FormState } from "@/lib/cms";

/** "10-14 Dec 2026", or both sides in full when the dates straddle a month or a year. */
function dateRange(from: string, to: string): string {
  if (!from || !to) return "Dates not set";
  const a = new Date(`${from}T00:00:00Z`);
  const b = new Date(`${to}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return "Dates not set";
  const month = (d: Date) => d.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" });
  if (a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth()) return `${a.getUTCDate()}-${b.getUTCDate()} ${month(b)} ${b.getUTCFullYear()}`;
  const side = (d: Date) => `${d.getUTCDate()} ${month(d)} ${d.getUTCFullYear()}`;
  return `${side(a)} - ${side(b)}`;
}

/**
 * The card as a customer sees it on the home page and the events list, drawn from what is typed right now.
 * It follows the draft, so it works before anything is published.
 */
export function EventPreview({ form, coverUrl, seatsLeft }: { form: FormState; coverUrl?: string | null; seatsLeft?: number | null }) {
  const str = (k: string) => String(form[k] ?? "").trim();
  const price = Number(form.basePricePaise ?? 0) * 100;
  const was = Number(form.originalPricePaise ?? 0) * 100;
  // Once places are set the count speaks for itself, so the typed urgency line is only used without them.
  const badge =
    typeof seatsLeft === "number"
      ? seatsLeft === 0 ? "Sold out" : seatsLeft <= 10 ? `Only ${seatsLeft} left` : null
      : str("seatsNote");

  return (
    <Card className="space-y-3 p-5">
      <div>
        <h2 className="font-semibold">How it looks to a customer</h2>
        <p className="text-sm text-muted">The card shown on the home page and the events list, from what you have typed. It updates as you edit.</p>
      </div>
      <div className="max-w-xs overflow-hidden rounded-2xl border border-border bg-surface shadow-sm">
        <div className="relative aspect-[4/5] bg-surface-2">
          {coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- a preview of media already served by the CDN
            <img src={coverUrl} alt="" className="size-full object-cover" />
          ) : (
            <div className="flex size-full items-center justify-center text-muted"><Ticket className="size-8" aria-hidden /></div>
          )}
          {badge && <span className="absolute left-3 top-3 rounded-full bg-danger px-3 py-1 text-xs font-bold text-white shadow">{badge}</span>}
        </div>
        <div className="space-y-1.5 p-4">
          <p className="text-base font-extrabold leading-snug">{str("title") || "Event name"}</p>
          {str("tagline") && <p className="text-sm font-semibold text-primary">{str("tagline")}</p>}
          <p className="flex items-center gap-1.5 text-sm text-muted">
            <CalendarDays className="size-4 shrink-0" aria-hidden />
            {dateRange(str("startDate"), str("endDate"))}
          </p>
          {str("venue") && (
            <p className="flex items-center gap-1.5 text-sm text-muted">
              <MapPin className="size-4 shrink-0" aria-hidden />
              {str("venue")}
            </p>
          )}
          <p className="flex flex-wrap items-baseline gap-2 pt-1">
            {was > price && <span className="text-sm text-muted line-through">{rupees(was)}</span>}
            <span className="text-xl font-extrabold tracking-tight">{price > 0 ? rupees(price) : "Price not set"}</span>
          </p>
          {str("priceNote") && <p className="text-xs text-muted">{str("priceNote")}</p>}
        </div>
      </div>
    </Card>
  );
}
