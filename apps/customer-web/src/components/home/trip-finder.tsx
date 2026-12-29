"use client";
import {
  ArrowRight,
  CalendarDays,
  MapPin,
  Search,
  Send,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Photo } from "@/components/common/media";
import { api } from "@/lib/api";
import { rupees } from "@/lib/format";
import type { HomeCard } from "@/types/home";
import { cleanSearchQuery, sanitiseSearchInput, searchQueryError } from "@/components/common/travel-form-validation";

export interface FinderOptions {
  places: Array<{
    slug: string;
    name: string;
    fromPaise?: number;
    trips: number;
  }>;
  months: Array<{ key: string; label: string; departures: number }>;
  budgets: Array<{
    label: string;
    minPaise?: number;
    maxPaise?: number;
    trips: number;
  }>;
  moods: Array<{ key: string; label: string; trips: number }>;
  examples: string[];
}

interface Match {
  understood: {
    destination?: string;
    month?: string;
    minPaise?: number;
    maxPaise?: number;
    travellers?: number;
    nights?: { min?: number; max?: number };
    moods: string[];
  };
  count: number;
  trips: HomeCard[];
  searchHref: string;
}

const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
const monthName = (key: string) =>
  new Date(`${key}-01T00:00:00Z`).toLocaleDateString("en-IN", {
    month: "long",
    timeZone: "UTC",
  });

/**
 * The home search bar. It reads what is typed ("goa", "under 25k", "beach in december") against the catalogue
 * (GET /home/finder/match) and suggests real pages as you type; Enter goes to the best one: a place on its own opens that
 * destination (its trips, spots and stays), anything else opens the search results with those filters.
 */
export function TripFinder({ options }: { options: FinderOptions | null }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [hint, setHint] = useState(0);
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<{ q: string; m: Match } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const box = useRef<HTMLElement>(null);
  const placeName = (slug?: string) =>
    options?.places.find((p) => p.slug === slug)?.name ?? slug;
  const moodName = (key?: string) =>
    options?.moods.find((m) => m.key === key)?.label ?? key;

  const read = (q: string) => api<Match>("home/finder/match", { query: { q } });

  /** Where a reading leads: one place alone opens its page; anything else, the filtered search; nothing, a text search. */
  const target = (q: string, m: Match | null) => {
    const u = m?.understood;
    const other =
      !!u &&
      (!!u.month ||
        u.minPaise !== undefined ||
        u.maxPaise !== undefined ||
        u.moods.length > 0 ||
        !!u.nights);
    if (u?.destination && !other) return `/destinations/${u.destination}`;
    if (m && u && (u.destination || other)) return m.searchHref;
    return `/search?type=package&q=${encodeURIComponent(q)}`;
  };

  // suggestions as you type, a moment after the last key
  useEffect(() => {
    const q = text.trim();
    if (q.length < 2 || searchQueryError(q)) return;
    let live = true;
    const t = setTimeout(() => {
      read(q)
        .then((m) => live && setFound({ q, m }))
        .catch(() => undefined);
    }, 220);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [text]);

  // close on a click outside or Escape
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) =>
      !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", out);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", out);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  // rotate the example in the box
  useEffect(() => {
    if (!options?.examples.length) return;
    const t = setInterval(
      () => setHint((h) => (h + 1) % options.examples.length),
      3500,
    );
    return () => clearInterval(t);
  }, [options]);

  const go = async () => {
    const q = cleanSearchQuery(text);
    const next = searchQueryError(q);
    setError(next);
    if (next || busy) return;
    setBusy(true);
    const m = found?.q === q ? found.m : await read(q).catch(() => null);
    setOpen(false);
    router.push(target(q, m));
    setBusy(false);
  };

  const q = text.trim();
  const m = found && q.length >= 2 && !searchQueryError(q) && found.q === q ? found.m : null;
  const u = m?.understood;
  const place = u?.destination
    ? options?.places.find((p) => p.slug === u.destination)
    : undefined;
  const summary = u
    ? [
        u.destination && placeName(u.destination),
        u.month && `in ${monthName(u.month)}`,
        u.maxPaise !== undefined && `under ${rupees(u.maxPaise)}`,
        u.minPaise !== undefined &&
          u.maxPaise === undefined &&
          `from ${rupees(u.minPaise)}`,
        u.moods[0] && moodName(u.moods[0])?.toLowerCase(),
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  const starters = options?.places.slice(0, 3) ?? [];
  const chip =
    "inline-flex items-center gap-1.5 rounded-full border border-[var(--ink)]/10 bg-white px-3 py-1.5 text-[13px] font-semibold text-[var(--ink)]/85 shadow-[0_4px_12px_-8px_rgb(14_27_43/0.5)] transition hover:-translate-y-px hover:border-[var(--brass)] hover:text-[var(--ink)]";
  const row = "flex items-center gap-3 px-4 py-2.5 hover:bg-[var(--paper)]";

  return (
    <section
      ref={box}
      aria-label="Search trips"
      className="relative z-30 w-full min-w-0"
    >
      <div className="relative w-full min-w-0">
        <div className="desk-field">
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              void go();
            }}
            className="relative box-border flex h-16 w-full min-w-0 max-w-full items-center gap-3 overflow-hidden bg-white pl-2.5 pr-2"
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-[var(--brass-light)]/25 text-[var(--brass)]">
              <Send
                className="size-[18px] -rotate-12"
                strokeWidth={2.25}
                aria-hidden
              />
            </span>
            <label htmlFor="trip-finder-input" className="sr-only">
              Where, when or what budget
            </label>
            <input
              id="trip-finder-input"
              value={text}
              onChange={(e) => {
                setText(sanitiseSearchInput(e.target.value));
                setError(undefined);
                setOpen(true);
              }}
              onFocus={() => setOpen(true)}
              autoComplete="off"
              maxLength={200}
              placeholder={
                options?.examples.length && options.examples[hint]?.length <= 19
                  ? `Try "${options.examples[hint]}"`
                  : "Search destinations"
              }
              className="h-full w-0 min-w-0 flex-1 bg-transparent text-base font-semibold text-[var(--ink)] placeholder:font-medium placeholder:text-muted/80 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              aria-label="Search"
              className="inline-flex h-12 shrink-0 items-center gap-2 rounded-md bg-accent px-4 text-sm font-bold text-white transition hover:bg-[var(--brass)] sm:px-6"
            >
              <Search className="size-4" aria-hidden />
              <span className="hidden sm:inline">Search journeys</span>
            </button>
          </form>
        </div>
        {error && <p className="mt-1.5 pl-4 text-xs font-medium text-danger" role="alert">{error}</p>}

        {open && m && (
          <div className="absolute inset-x-0 top-full mt-2 animate-[rise-in_180ms_ease-out_both] overflow-hidden rounded-3xl border border-[var(--ink)]/10 bg-white py-2 shadow-[0_28px_60px_-28px_rgb(14_27_43/0.6)] motion-reduce:animate-none">
            {place && (
              <Link
                href={`/destinations/${place.slug}`}
                onClick={() => setOpen(false)}
                className={row}
              >
                <MapPin
                  className="size-4 shrink-0 text-[var(--brass)]"
                  aria-hidden
                />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="font-bold text-[var(--ink)]">
                    {place.name}
                  </span>
                  <span className="text-muted">
                    {" "}
                    · trips, places to see and stays
                  </span>
                </span>
              </Link>
            )}
            {m.count > 0 && summary && (
              <Link
                href={m.searchHref}
                onClick={() => setOpen(false)}
                className={row}
              >
                <Search
                  className="size-4 shrink-0 text-[var(--brass)]"
                  aria-hidden
                />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="font-bold text-[var(--ink)]">
                    {m.count} {m.count === 1 ? "trip" : "trips"}
                  </span>
                  <span className="text-muted"> · {summary}</span>
                </span>
                <ArrowRight
                  className="size-4 shrink-0 text-muted"
                  aria-hidden
                />
              </Link>
            )}
            {m.trips.length > 0 && (
              <>
                <p className="px-4 pb-1 pt-2 text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
                  Leaving soonest
                </p>
                {m.trips.map((t) => (
                  <Link
                    key={t.key}
                    href={t.href}
                    onClick={() => setOpen(false)}
                    className="flex items-center gap-3 px-4 py-2 hover:bg-[var(--paper)]"
                  >
                    <Photo
                      media={t.image}
                      seed={t.key}
                      play={false}
                      className="size-11 shrink-0 rounded-xl"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-[var(--ink)]">
                        {t.title}
                      </span>
                      <span className="flex items-center gap-2.5 text-xs text-muted">
                        {t.location && (
                          <span className="truncate">{t.location}</span>
                        )}
                        {t.nextDeparture && (
                          <span className="inline-flex shrink-0 items-center gap-1 text-success">
                            <CalendarDays className="size-3" aria-hidden />{" "}
                            {day(t.nextDeparture)}
                          </span>
                        )}
                      </span>
                    </span>
                    {t.kind === "experience" && t.priceFromPaise !== undefined && (
                      <span className="shrink-0 font-display text-sm font-extrabold text-[var(--ink)]">
                        {rupees(t.priceFromPaise)}
                      </span>
                    )}
                  </Link>
                ))}
              </>
            )}
            {m.count === 0 && !place && (
              <Link
                href={`/search?type=package&q=${encodeURIComponent(q)}`}
                onClick={() => setOpen(false)}
                className={`${row} text-sm`}
              >
                <Search
                  className="size-4 shrink-0 text-[var(--brass)]"
                  aria-hidden
                />
                <span className="flex-1 text-[var(--ink)]">
                  Search all trips for{" "}
                  <span className="font-bold">&ldquo;{q}&rdquo;</span>
                </span>
              </Link>
            )}
          </div>
        )}
      </div>

      {starters.length > 0 && (
        <div className="desk-popular">
          <span className="text-xs font-semibold text-muted">Try</span>
          {starters.map((p) => (
            <Link
              key={p.slug}
              href={`/destinations/${p.slug}`}
              className={chip}
            >
              <MapPin className="size-3 text-[var(--brass)]" aria-hidden />
              {p.name}
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
