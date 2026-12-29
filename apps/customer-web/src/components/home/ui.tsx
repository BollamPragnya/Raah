import { ArrowRight, CalendarDays, Clock, MapPin, Star } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Photo } from "@/components/common/media";
import { HomeReveal } from "./reveal";
import { cx } from "@/components/ui/kit";
import { rupees } from "@/lib/format";
import type { HomeCard } from "@/types/home";

/*
 * One visual system for every home section:
 *  - Section: a full-width band on the same warm paper as the hero, with the same vertical rhythm (a hairline between bands).
 *  - SectionHeader: eyebrow, title with one coral phrase, subtitle, and an optional "view all" link on the right.
 *  - MediaCard: the one photo card (rounded-2xl, bottom gradient, location chip, title, one meta line).
 *  - TripCard: the one product card, same radius and shadow, for trips with dates and prices.
 */

export function Section({ children, tone = "plain", id, label }: { children: ReactNode; tone?: "plain" | "white"; id?: string; label?: string }) {
  return (
    <section aria-labelledby={id} aria-label={id ? undefined : label} className={cx("py-10 sm:py-14", tone === "white" ? "bg-white" : "bg-background", tone === "white" && "border-t border-[var(--ink)]/[0.07]")}>
      <div className="container-page"><HomeReveal>{children}</HomeReveal></div>
    </section>
  );
}

export function SectionHeader({ id, eyebrow, title, accent, subtitle, action }: { id?: string; gate?: number; eyebrow: string; title: string; accent?: string; subtitle?: string; action?: { href: string; label: string } }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="max-w-2xl">
        <p className="flex items-center gap-2.5 text-xs font-bold uppercase tracking-[0.2em] text-foreground/60">
          {eyebrow}
        </p>
        <h2 id={id} className="journal-heading mt-2">
          {title} {accent && <span className="text-[var(--brass)]">{accent}</span>}
        </h2>
        {subtitle && <p className="mt-2 text-[15px] leading-relaxed text-muted">{subtitle}</p>}
      </div>
      {action && (
        <Link href={action.href} className="group inline-flex items-center gap-1.5 rounded-full border border-[var(--ink)]/15 bg-surface px-4 py-2 text-sm font-semibold text-[var(--ink)] transition hover:border-[var(--ink)]">
          {action.label} <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
        </Link>
      )}
    </div>
  );
}

export const callbackHref = (c: Pick<HomeCard, "title">) => `/callback?interest=${encodeURIComponent(c.title)}`;

export const nightsLabel = (c: HomeCard): string | undefined =>
  c.durationNights !== undefined && c.durationDays !== undefined
    ? `${c.durationDays}D / ${c.durationNights}N`
    : c.durationHours
      ? c.durationHours < 1
        ? `${Math.round(c.durationHours * 60)} min`
        : `${c.durationHours} hr${c.durationHours === 1 ? "" : "s"}`
      : undefined;

export const shortDate = (iso: string): string => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** The single photo card. `badge` sits top-left (e.g. "Open · 4 departures"); the meta line defaults to price or trip count. */
export function MediaCard({ card, ratio = "portrait", badge, meta, big }: { card: HomeCard; ratio?: "portrait" | "square" | "fill"; badge?: ReactNode; meta?: ReactNode; big?: boolean }) {
  const line = meta ?? (card.kind === "experience" && card.priceFromPaise !== undefined ? <>From <strong className="font-bold text-white">{rupees(card.priceFromPaise)}</strong></> : card.tripCount ? `${card.tripCount} trips and experiences` : nightsLabel(card));
  return (
    <Link
      href={card.href}
      className={cx(
        "group relative isolate block overflow-hidden rounded-2xl bg-foreground shadow-card transition duration-300 hover:-translate-y-1 hover:shadow-lift",
        ratio === "portrait" && "aspect-[4/5]",
        ratio === "square" && "aspect-square",
        ratio === "fill" && "size-full",
      )}
    >
      <Photo media={card.image} seed={card.key} className="absolute inset-0 -z-10 size-full transition-transform duration-700 group-hover:scale-105" />
      <span aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />
      <span className="absolute left-3 top-3 flex flex-wrap gap-1.5">
        {badge}
        {!badge && card.location && (
          <span className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-foreground backdrop-blur">
            <MapPin className="size-3 text-accent" aria-hidden /> {card.location}
          </span>
        )}
      </span>
      <span className="absolute inset-x-0 bottom-0 p-4 text-white">
        {badge && card.location && <span className="mb-0.5 flex items-center gap-1 text-xs text-white/80"><MapPin className="size-3" aria-hidden /> {card.location}</span>}
        <span className={cx("block font-bold leading-snug", big ? "text-2xl sm:text-3xl" : "line-clamp-2 text-lg")}>{card.title}</span>
        {line && <span className="mt-1 block text-sm text-white/80">{line}</span>}
      </span>
      <span aria-hidden className="absolute bottom-4 right-4 grid size-9 translate-y-1 place-items-center rounded-full bg-[var(--brass)] text-white opacity-0 shadow-lg transition group-hover:translate-y-0 group-hover:opacity-100">
        <ArrowRight className="size-4" />
      </span>
    </Link>
  );
}

/** The single product card: photo, duration and next date, title, route, price and a callback link. */
export function TripCard({ card }: { card: HomeCard }) {
  const nights = nightsLabel(card);
  const route = card.route ?? [];
  return (
    <article className="group flex h-full flex-col overflow-visible rounded-2xl border border-border bg-surface shadow-card transition duration-300 hover:-translate-y-1 hover:shadow-lift">
      <Link href={card.href} className="relative block overflow-hidden rounded-t-2xl" aria-label={card.title}>
        <Photo media={card.image} seed={card.key} className="aspect-[4/3] w-full transition-transform duration-700 group-hover:scale-105" />
        <span className="absolute left-3 top-3 flex flex-wrap gap-1.5">
          {card.location && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold backdrop-blur">
              <MapPin className="size-3 text-accent" aria-hidden /> {card.location}
            </span>
          )}
          {card.seatsLeft !== undefined && card.seatsLeft > 0 && card.seatsLeft <= 8 && <span className="rounded-full bg-accent px-2.5 py-1 text-[11px] font-bold text-white">{card.seatsLeft} seats left</span>}
        </span>
        {card.rating && card.ratingCount > 0 ? (
          <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-white/95 px-2 py-0.5 text-xs font-bold">
            {card.rating.toFixed(1)} <Star className="size-3 fill-star text-star" aria-hidden /> <span className="font-medium text-muted">({card.ratingCount})</span>
          </span>
        ) : null}
      </Link>
      <div aria-hidden className="relative h-0 border-t-2 border-dashed border-border">
        <span className="absolute -left-2.5 -top-2.5 size-5 rounded-full bg-background ring-1 ring-border [clip-path:inset(0_0_0_50%)]" />
        <span className="absolute -right-2.5 -top-2.5 size-5 rounded-full bg-background ring-1 ring-border [clip-path:inset(0_50%_0_0)]" />
      </div>
      <div className="flex flex-1 flex-col p-4">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-muted">
          {nights && (
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3.5" aria-hidden /> {nights}
            </span>
          )}
          {card.nextDeparture && (
            <span className="inline-flex items-center gap-1 text-success">
              <CalendarDays className="size-3.5" aria-hidden /> Next {shortDate(card.nextDeparture)}
            </span>
          )}
        </p>
        <Link href={card.href} className="mt-1.5 line-clamp-2 text-[17px] font-bold leading-snug hover:text-primary">
          {card.title}
        </Link>
        {route.length > 0 && (
          <p className="mt-1.5 line-clamp-1 text-xs text-muted">
            {route.slice(0, 3).join(" › ")}
            {route.length > 3 && ` +${route.length - 3}`}
          </p>
        )}
        <div className="mt-auto flex items-end justify-between gap-3 border-t border-border pt-3.5">
          {card.kind === "experience" && card.priceFromPaise !== undefined ? (
            <p className="leading-tight">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-muted">From</span>
              <span className="text-lg font-extrabold">{rupees(card.priceFromPaise)}</span>
              <span className="text-xs text-muted"> /person</span>
            </p>
          ) : (
            <span />
          )}
          <Link href={callbackHref(card)} className="text-sm font-semibold text-accent hover:underline">
            Plan it with us
          </Link>
        </div>
      </div>
    </article>
  );
}

/** The one small rounded chip used for searches, tabs and filters across the page. */
export const chipClass = (active = false) =>
  cx("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 py-2 text-sm font-semibold transition", active ? "border-[var(--ink)] bg-[var(--ink)] text-white" : "border-border bg-surface text-foreground/75 hover:border-foreground/30 hover:text-foreground");



