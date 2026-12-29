"use client";
import { ArrowRight, CalendarDays, Clock, Heart, Landmark, MapPin, Mountain, Stamp, Star, Sun, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { Photo } from "@/components/common/media";
import { cx } from "@/components/ui/kit";
import { rupees } from "@/lib/format";
import type { HomeCard, HomeTab } from "@/types/home";
import { Scroller } from "./interactive";
import { MediaCard, nightsLabel } from "./ui";

const MOOD_STYLE: Record<string, { icon: typeof Mountain; line: string }> = {
  adventure: { icon: Mountain, line: "Thin air, long roads, big views" },
  relaxing: { icon: Sun, line: "Slow mornings, warm water" },
  romantic: { icon: Heart, line: "Just the two of you" },
  cultural: { icon: Landmark, line: "Old streets, new flavours" },
};

const BOARDING_MS = 6000;

/**
 * Gate 01: choose a feeling, then browse matching trips. The selection stays put until the visitor changes it.
 */
export function MoodPicker({ moods }: { moods: HomeTab[] }) {
  const [active, setActive] = useState(0);
  const current = moods[active] ?? moods[0];
  if (!current) return null;
  const pick = (i: number) => setActive(i);
  // Give each feeling a different cover where possible.
  const used = new Set<string>();
  const covers = moods.map((m) => {
    const c = m.cards.find((x) => x.image && !used.has(x.image.id)) ?? m.cards.find((x) => x.image);
    if (c?.image) used.add(c.image.id);
    return c?.image ?? null;
  });
  const currentStyle = MOOD_STYLE[current.key] ?? MOOD_STYLE.adventure!;

  return (
    <div className="overflow-hidden rounded-[2rem] border border-[var(--ink)]/10 bg-[var(--paper)] p-3 shadow-card sm:p-5">
      <div role="tablist" aria-label="Choose a travel mood" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {moods.map((m, i) => {
          const style = MOOD_STYLE[m.key] ?? MOOD_STYLE.adventure!;
          const on = i === active;
          const cover = covers[i] ?? null;
          return (
            <button
              key={m.key}
              id={`mood-tab-${m.key}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls="mood-results"
              onClick={() => pick(i)}
              className={cx("group relative isolate flex aspect-[4/3] cursor-pointer flex-col justify-between overflow-hidden rounded-3xl p-4 text-left text-white transition duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--brass)] sm:p-5", on ? "-translate-y-1 shadow-lift ring-2 ring-[var(--brass-light)]" : "shadow-card ring-1 ring-[var(--ink)]/10 hover:-translate-y-0.5 hover:shadow-lift")}
            >
              <Photo media={cover} seed={m.key} play={on} className={cx("absolute inset-0 -z-20 size-full transition-transform duration-700", on ? "animate-[drift_9s_ease-in-out_infinite_alternate] motion-reduce:animate-none" : "scale-105 grayscale-[25%] group-hover:scale-110 group-hover:grayscale-0")} />
              <span aria-hidden className={cx("absolute inset-0 -z-10 transition duration-500", on ? "bg-gradient-to-t from-[var(--ink)]/95 via-[var(--ink)]/45 to-[var(--ink)]/10" : "bg-[var(--ink)]/70 group-hover:bg-[var(--ink)]/55")} />

              <span className="flex w-full items-center justify-between gap-2">
                <span className="rounded-md bg-[var(--ink)]/80 px-2 py-1 font-mono text-[11px] font-bold tracking-wider text-[var(--brass-light)] ring-1 ring-white/10">01{String.fromCharCode(65 + i)}</span>
                <span className={cx("rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] backdrop-blur", on ? "bg-[var(--brass-light)] text-[var(--ink)]" : "bg-white/15 text-white/90")}>{on ? "Selected" : `${m.cards.length} trip${m.cards.length === 1 ? "" : "s"}`}</span>
              </span>

              <span>
                <style.icon className={cx("size-7 text-[var(--brass-light)] transition duration-300", on && "-translate-y-0.5 scale-110")} aria-hidden />
                <span className="mt-2 block font-display text-2xl font-extrabold uppercase leading-none tracking-tight sm:text-[1.7rem]">{m.label}</span>
                <span className="mt-1.5 block text-sm text-white/85">{style.line}</span>
                <span className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-[var(--brass-light)]">{on ? `Showing ${m.cards.length} ${m.cards.length === 1 ? "trip" : "trips"} below` : `Explore ${m.cards.length} ${m.cards.length === 1 ? "trip" : "trips"}`} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden /></span>
              </span>
            </button>
          );
        })}
      </div>
      <div id="mood-results" role="tabpanel" aria-labelledby={`mood-tab-${current.key}`} className="mt-4 rounded-[1.5rem] border border-[var(--ink)]/10 border-t-2 border-t-[var(--brass)]/45 bg-white p-4 sm:mt-5 sm:p-5">
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--brass)]">Your {current.label.toLowerCase()} mood</p>
            <h3 aria-live="polite" className="mt-1 font-display text-xl font-extrabold text-[var(--ink)] sm:text-2xl">Trips picked for you</h3>
            <p className="mt-1 text-sm text-muted">{currentStyle.line}</p>
          </div>
          <span className="shrink-0 rounded-full bg-[var(--paper)] px-3 py-1.5 text-xs font-bold text-[var(--ink)]">{current.cards.length} {current.cards.length === 1 ? "trip" : "trips"}</span>
        </div>
        <Scroller key={current.key} label={`${current.label} ideas`} hint={`Swipe to explore ${current.label.toLowerCase()} trips`} itemClass="w-[78%] sm:w-[46%] lg:w-[calc((100%-3rem)/4)]">
          {current.cards.map((c, i) => (
            <div key={c.key} style={{ animationDelay: `${i * 80}ms` }} className="animate-[rise-in_500ms_ease-out_both] motion-reduce:animate-none">
              <MediaCard card={c} ratio="portrait" />
            </div>
          ))}
        </Scroller>
      </div>
    </div>
  );
}
/** Gate 03, "Explore a place, stop by stop": pick a destination on the left; its places appear as a route on the right. */
export function DestinationExplorer({ tabs }: { tabs: HomeTab[] }) {
  const [active, setActive] = useState(tabs[0]?.key);
  const current = tabs.find((t) => t.key === active) ?? tabs[0];
  if (!current) return null;
  const cover = current.cards[0];
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[270px_minmax(0,1fr)]">
      <div role="tablist" aria-label="Destinations" className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:flex-col lg:justify-start lg:gap-1.5 lg:px-0 [&::-webkit-scrollbar]:hidden">
        {tabs.map((t, i) => {
          const on = t.key === current.key;
          return (
            <div key={t.key} className="shrink-0">
              <button
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setActive(t.key)}
                className={cx("relative flex w-full items-center gap-3 overflow-hidden rounded-2xl px-4 py-3 text-left transition lg:py-3.5 lg:text-[15px]", on ? "bg-gradient-to-r from-[var(--brass-light)]/30 to-white shadow-card ring-1 ring-[var(--brass)]/50" : "hover:bg-surface")}
              >
                {on && <span aria-hidden className="absolute inset-y-0 left-0 w-1 bg-[var(--brass)]" />}
                <span className={cx("font-mono text-xs font-bold", on ? "text-[var(--brass)]" : "text-muted")}>{String(i + 1).padStart(2, "0")}</span>
                <span className="font-bold text-[var(--ink)]">{t.label}</span>
                <span className="ml-auto hidden text-xs text-muted lg:inline">{t.cards.length} stops</span>
              </button>
            </div>
          );
        })}
      </div>
      <div className="grid grid-cols-1 overflow-hidden rounded-3xl border border-[var(--ink)]/10 bg-surface shadow-card md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="relative min-h-72 lg:min-h-[var(--panel-h)]" style={{ "--panel-h": `${Math.min(460, Math.max(340, tabs.length * 58))}px` } as CSSProperties}>
          <Photo media={cover?.image ?? null} seed={cover?.key} className="absolute inset-0 size-full" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
          <p className="absolute bottom-5 left-5 font-display text-4xl font-black uppercase tracking-tight text-white drop-shadow">{current.label}</p>
        </div>
        <ol className="relative flex flex-col justify-center space-y-2 p-5 lg:p-7 before:absolute before:bottom-10 before:left-[2.15rem] before:top-10 lg:before:left-[2.65rem] before:border-l-2 before:border-dashed before:border-[var(--brass)]/40">
          {current.cards.map((c, i) => (
            <li key={c.key}>
              <Link href={c.href} className="group relative flex items-center gap-3 rounded-2xl p-2 transition hover:bg-[var(--paper)]">
                <span className="relative z-10 grid size-7 shrink-0 place-items-center rounded-full bg-[var(--brass)] text-xs font-bold text-white ring-4 ring-surface">{i + 1}</span>
                <Photo media={c.image} seed={c.key} play={false} className="size-16 shrink-0 rounded-xl lg:size-[4.5rem]" />
                <span className="min-w-0">
                  <span className="block truncate font-bold text-[var(--ink)] group-hover:text-[var(--brass)] lg:text-[17px]">{c.title}</span>
                  {c.summary && <span className="line-clamp-2 text-xs text-muted lg:text-sm">{c.summary}</span>}
                </span>
              </Link>
            </li>
          ))}
          <li className="pl-12 pt-2">
            <Link href={`/destinations/${current.key}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--ink)] hover:text-[var(--brass)]">
              All {current.label} trips <ArrowRight className="size-4" aria-hidden />
            </Link>
          </li>
        </ol>
      </div>
    </div>
  );
}

const TIME_NOTE: Record<string, string> = { short: "Fri to Mon, back by Tuesday", long: "Take the full week off", "visa-easy": "Visa on arrival or e-visa" };

/** The big figure on a calendar page: the real range of nights in that tab (or a passport for the visa tab). */
function nightsRange(t: HomeTab): string | null {
  const n = t.cards.map((c) => c.durationNights).filter((x): x is number => x !== undefined);
  if (n.length === 0) return null;
  const lo = Math.min(...n);
  const hi = Math.max(...n);
  return t.key === "long" ? `${lo}+` : lo === hi ? String(lo) : `${lo}\u2013${hi}`;
}

/** Gate 05, "How much time do you have?": tear-off calendar pages to choose from; the trips show as photo cards with a nights tile. */
export function TimePicker({ plans }: { plans: HomeTab[] }) {
  const [active, setActive] = useState(plans[0]?.key);
  const current = plans.find((p) => p.key === active) ?? plans[0];
  if (!current) return null;
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
      <div role="tablist" aria-label="Time you have" className="grid grid-cols-3 content-start items-start gap-3 lg:grid-cols-1 lg:grid-rows-3 lg:content-stretch lg:items-stretch lg:gap-4">
        {plans.map((p) => {
          const on = p.key === current.key;
          const range = nightsRange(p);
          return (
            <button
              key={p.key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setActive(p.key)}
              className={cx("group flex h-full flex-col overflow-hidden rounded-2xl bg-surface text-left transition duration-300", on ? "shadow-card ring-2 ring-[var(--brass)]" : "ring-2 ring-[var(--ink)]/10 hover:ring-[var(--ink)]/25")}
            >
              <span className={cx("flex items-center justify-between px-4 py-2 text-[10px] font-bold uppercase tracking-[0.18em]", on ? "bg-[var(--brass)] text-white" : "bg-[var(--brass-light)]/35 text-[var(--ink)]/70")}>
                {p.key === "visa-easy" ? "Passport" : "Nights"}
                <span className="hidden gap-1 sm:flex" aria-hidden>
                  <span className="size-1.5 rounded-full bg-current opacity-60" />
                  <span className="size-1.5 rounded-full bg-current opacity-60" />
                </span>
              </span>
              <span className="flex flex-1 items-center gap-4 p-4 lg:gap-5 lg:p-6">
                <span className={cx("font-display text-4xl font-black leading-none lg:text-6xl", on ? "text-[var(--brass)]" : "text-[var(--ink)]")}>
                  {p.key === "visa-easy" || !range ? <Stamp className="size-10 lg:size-14" aria-hidden /> : range}
                </span>
                <span className="hidden min-w-0 sm:block">
                  <span className="block font-bold leading-tight text-[var(--ink)] lg:text-lg">{p.label}</span>
                  <span className="mt-0.5 block text-xs text-muted lg:text-sm">{TIME_NOTE[p.key] ?? ""}</span>
                  <span className="mt-1.5 block text-xs font-semibold text-[var(--brass)]">{p.cards.length} trips</span>
                </span>
              </span>
              <span className="block px-4 pb-3 text-xs font-bold text-[var(--ink)] sm:hidden">{p.label}</span>
            </button>
          );
        })}
      </div>

      <div role="tabpanel">
      <ul className="grid grid-cols-2 gap-4 md:grid-cols-3">
        {[...current.cards.slice(0, 6), ...Array.from({ length: Math.max(0, 6 - current.cards.length) }, () => null)].map((slot, i) => {
          // Empty slots hold a hidden copy of a real card, so the grid is the same height on every tab.
          const c = slot ?? current.cards[0];
          if (!c) return null;
          const pad = !slot;
          const visa = current.key === "visa-easy" || c.durationNights === undefined;
          return (
            <li key={pad ? `pad-${i}` : `${current.key}-${c.key}`} aria-hidden={pad || undefined} style={{ animationDelay: `${i * 60}ms` }} className={pad ? "pointer-events-none invisible" : "animate-[rise-in_450ms_ease-out_both] motion-reduce:animate-none"}>
              <Link href={c.href} tabIndex={pad ? -1 : undefined} className="group block overflow-hidden rounded-2xl bg-surface shadow-card ring-1 ring-[var(--ink)]/5 transition duration-300 hover:-translate-y-1 hover:shadow-lift">
                <span className="relative block overflow-hidden">
                  <Photo media={c.image} seed={c.key} className="aspect-[4/3] w-full transition-transform duration-700 group-hover:scale-105 lg:aspect-[16/9]" />
                  <span className="absolute left-3 top-3 min-w-16 overflow-hidden rounded-lg bg-white px-0 text-center shadow-md">
                    <span className="block bg-[var(--brass)] px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest text-white">{visa ? "Visa" : "Nights"}</span>
                    <span className="block py-1 font-display text-xl font-black leading-none text-[var(--ink)]">{visa ? "Easy" : c.durationNights}</span>
                  </span>
                </span>
                <span className="block p-4">
                  <span className="block truncate font-bold text-[var(--ink)] group-hover:text-[var(--brass)]">{c.title}</span>
                  <span className="mt-0.5 flex items-center gap-1 text-xs text-muted">
                    <MapPin className="size-3" aria-hidden /> {c.location ?? c.title}
                  </span>
                  <span className="mt-3 flex items-end justify-between gap-2 border-t border-[var(--ink)]/10 pt-3">
                    {c.kind === "experience" && c.priceFromPaise !== undefined ? (
                      <span className="leading-tight">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-muted">From</span>
                        <span className="font-display text-lg font-extrabold text-[var(--ink)]">{rupees(c.priceFromPaise)}</span>
                      </span>
                    ) : (
                      <span />
                    )}
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brass)]">
                      See dates <ArrowRight className="size-3" aria-hidden />
                    </span>
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      </div>
    </div>
  );
}

/** India as expanding strips: hover or focus opens a strip (on phones they stack as plain tiles). */
export function IndiaStrips({ cards }: { cards: HomeCard[] }) {
  const [open, setOpen] = useState(0);
  return (
    <div className="grid grid-cols-2 gap-3 md:flex md:h-[460px]">
      {cards.slice(0, 6).map((c, i) => {
        const on = i === open;
        return (
          <Link
            key={c.key}
            href={c.href}
            onMouseEnter={() => setOpen(i)}
            onFocus={() => setOpen(i)}
            className={cx("group relative isolate aspect-[3/4] overflow-hidden rounded-3xl bg-foreground transition-[flex-grow] duration-500 ease-out md:aspect-auto md:min-w-[72px]", on ? "md:grow-[5]" : "md:grow")}
          >
            <Photo media={c.image} seed={c.key} className="absolute inset-0 -z-10 size-full" />
            <span aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-black/80 via-black/20 to-black/10" />
            <span className={cx("absolute bottom-5 left-1/2 hidden -translate-x-1/2 whitespace-nowrap font-display text-xl font-black uppercase tracking-[0.2em] text-white [writing-mode:vertical-rl] rotate-180 md:block", on && "md:hidden")}>{c.title}</span>
            <span className={cx("absolute inset-x-0 bottom-0 p-5 text-white", on ? "md:block" : "md:hidden")}>
              <span className="block text-xs font-semibold uppercase tracking-[0.2em] text-[var(--brass-light)]">{c.location}</span>
              <span className="mt-1 block font-display text-2xl font-black uppercase md:text-4xl">{c.title}</span>
              <span className="mt-2 block text-sm text-white/80">
                {c.tripCount ? `${c.tripCount} trips` : ""}
                {c.kind === "experience" && c.priceFromPaise !== undefined ? ` · from ${rupees(c.priceFromPaise)}` : ""}
              </span>
            </span>
          </Link>
        );
      })}
    </div>
  );
}

/** Gate 02: the top five as a chart; the featured rank cycles like the boarding gates until the visitor picks one. */
export function TopFiveBoard({ cards }: { cards: HomeCard[] }) {
  const top = cards.slice(0, 5);
  const [active, setActive] = useState(0);
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    if (!auto || top.length < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setActive((i) => (i + 1) % top.length), BOARDING_MS);
    return () => clearInterval(t);
  }, [auto, top.length]);
  const c = top[active];
  if (!c) return null;
  const pick = (i: number) => {
    setActive(i);
    setAuto(false);
  };
  const rank = (i: number) => String(i + 1).padStart(2, "0");
  const facts = [
    nightsLabel(c) && { icon: Clock, text: nightsLabel(c)! },
    c.nextDeparture && { icon: CalendarDays, text: `Next departure ${shortDay(c.nextDeparture)}` },
    c.seatsLeft !== undefined && c.seatsLeft <= 8 && { icon: Users, text: `${c.seatsLeft} seats left` },
    c.rating && c.ratingCount > 0 && { icon: Star, text: `${c.rating.toFixed(1)} from ${c.ratingCount} reviews` },
  ].filter(Boolean) as Array<{ icon: typeof Clock; text: string }>;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <article className="relative isolate flex min-h-[420px] flex-col justify-between overflow-hidden rounded-3xl p-6 text-white shadow-lift sm:p-8">
        {top.map((t, i) => (
          <Photo key={t.key} media={t.image} seed={t.key} play={i === active} className={cx("absolute inset-0 -z-20 size-full transition-opacity duration-700", i === active ? "animate-[drift_9s_ease-in-out_infinite_alternate] opacity-100 motion-reduce:animate-none" : "opacity-0")} />
        ))}
        <span aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
        <div className="flex items-start justify-between gap-3">
          <span className="font-display text-[5.5rem] font-black leading-none text-transparent [-webkit-text-stroke:2px_var(--brass-light)] sm:text-[7rem]">{rank(active)}</span>
          <span className="rounded-md bg-white/90 px-2 py-1 font-mono text-[11px] font-bold tracking-wider text-[var(--ink)]">RANK {rank(active)} / {rank(top.length - 1)}</span>
        </div>
        <div key={c.key} className="animate-[rise-in_500ms_ease-out_both] motion-reduce:animate-none">
          {c.location && <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--brass-light)]">{c.location}</p>}
          <h3 className="mt-1 font-display text-3xl font-extrabold uppercase leading-[1.05] tracking-tight sm:text-4xl">{c.title}</h3>
          {c.summary && <p className="mt-2 line-clamp-2 max-w-lg text-sm text-white/80">{c.summary}</p>}
          {facts.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-2">
              {facts.map((f) => (
                <li key={f.text} className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-3 py-1.5 text-xs font-semibold backdrop-blur ring-1 ring-white/15">
                  <f.icon className="size-3.5 text-[var(--brass-light)]" aria-hidden /> {f.text}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {c.kind === "experience" && c.priceFromPaise !== undefined && (
              <p className="mr-2 leading-tight">
                <span className="block text-[10px] font-bold uppercase tracking-widest text-white/60">From</span>
                <span className="font-display text-2xl font-extrabold">{rupees(c.priceFromPaise)}</span>
              </p>
            )}
            <Link href={c.href} className="inline-flex items-center gap-2 rounded-full bg-[var(--brass-light)] px-5 py-2.5 text-sm font-bold text-[var(--ink)] transition hover:bg-white">
              See the trip <ArrowRight className="size-4" aria-hidden />
            </Link>
            <Link href={`/callback?interest=${encodeURIComponent(c.title)}`} className="inline-flex items-center gap-2 rounded-full border border-white/40 px-5 py-2.5 text-sm font-bold transition hover:bg-white hover:text-[var(--ink)]">
              Plan it with us
            </Link>
          </div>
        </div>
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-1 bg-white/10">
          <span key={`${active}-${auto}`} className={cx("block h-full origin-left bg-[var(--brass)]", auto ? "animate-[boarding_6s_linear_both] motion-reduce:animate-none" : "")} />
        </span>
      </article>

      <ol className="flex flex-col gap-2.5" aria-label="Top five">
        {top.map((t, i) => {
          const on = i === active;
          return (
            <li key={t.key} className="flex-1">
              <Link
                href={t.href}
                onMouseEnter={() => pick(i)}
                onFocus={() => pick(i)}
                aria-current={on ? "true" : undefined}
                className={cx("group relative flex h-full w-full items-center gap-4 overflow-hidden rounded-2xl bg-surface p-3 text-left transition duration-300", on ? "bg-gradient-to-r from-[var(--brass-light)]/30 to-white shadow-card ring-1 ring-[var(--brass)]/50" : "ring-1 ring-[var(--ink)]/10 hover:ring-[var(--ink)]/25")}
              >
                {on && <span aria-hidden className="absolute inset-y-0 left-0 w-1 bg-[var(--brass)]" />}
                <span className={cx("w-12 shrink-0 text-center font-display text-3xl font-black leading-none", on ? "text-[var(--brass)]" : "text-transparent [-webkit-text-stroke:1.5px_var(--ink)]")}>{rank(i)}</span>
                <Photo media={t.image} seed={t.key} play={false} className={cx("size-14 shrink-0 rounded-xl transition", on ? "ring-2 ring-[var(--brass)]" : "grayscale-[30%] group-hover:grayscale-0")} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{t.title}</span>
                  <span className="block truncate text-xs text-muted">
                    {t.location}
                    {t.kind === "experience" && t.priceFromPaise !== undefined && ` · from ${rupees(t.priceFromPaise)}`}
                  </span>
                </span>
                <span className={cx("shrink-0 items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[var(--brass)]", on ? "hidden sm:inline-flex" : "hidden")}>View trip <ArrowRight className="size-3" aria-hidden /></span>
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const shortDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "UTC" });

/** Gate 07: postcard-inspired destination cards keep key details and the trip link visible. */
export function Postcard({ card }: { card: HomeCard }) {
  return (
    <article className="group h-full rounded-[1.35rem] bg-white p-2.5 shadow-card ring-1 ring-[var(--ink)]/10 transition duration-300 hover:-translate-y-1 hover:shadow-lift">
      <Link href={card.href} aria-label={`Explore trips to ${card.title}`} className="flex h-full flex-col rounded-[0.95rem] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--brass)]">
        <span className="relative block aspect-[4/3] overflow-hidden rounded-[0.8rem] bg-[var(--paper)]">
          <Photo media={card.image} seed={card.key} className="absolute inset-0 size-full transition-transform duration-700 group-hover:scale-105" />
          <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
          {card.location && <span className="absolute right-2.5 top-2.5 inline-flex max-w-[75%] items-center gap-1.5 rounded-md border border-dashed border-[var(--brass)]/50 bg-[var(--paper)] px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink)] shadow-sm"><Stamp className="size-3.5 text-[var(--brass)]" aria-hidden />{card.location}</span>}
          <span aria-hidden className="absolute bottom-2.5 left-3 font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-white/90">A place to remember</span>
        </span>
        <span className="flex flex-1 flex-col px-2 pb-2 pt-3">
          <span className="line-clamp-2 font-display text-lg font-extrabold leading-tight text-[var(--ink)] group-hover:text-[var(--brass)]">{card.title}</span>
          {card.summary && <span className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted">{card.summary}</span>}
          <span className="mt-auto flex items-end justify-between gap-2 border-t border-dashed border-[var(--ink)]/15 pt-3">
            {card.kind === "experience" && card.priceFromPaise !== undefined ? <span className="leading-tight"><span className="block text-[9px] font-bold uppercase tracking-wider text-muted">Trips from</span><span className="font-display text-base font-extrabold text-[var(--ink)]">{rupees(card.priceFromPaise)}</span></span> : <span className="text-xs font-medium text-muted">Find your next trip</span>}
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--ink)] px-3 py-2 text-[11px] font-bold text-white transition group-hover:bg-[var(--brass)]">Explore <ArrowRight className="size-3.5" aria-hidden /></span>
          </span>
        </span>
      </Link>
    </article>
  );
}


