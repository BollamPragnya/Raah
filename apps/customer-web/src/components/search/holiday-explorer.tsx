"use client";
import { ArrowRight, BedDouble, Car, Clock, Compass, Filter, CalendarDays, Grid2X2, Heart, List, MapPin, Plane, Search, Star, Utensils } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { HolidayCardCarousel, holidayCardPhotos } from "./holiday-card-carousel";
import { ActiveOfferBanner } from "@/components/offers/active-offer-banner";
import { date } from "@/lib/format";
import { DURATIONS, FIRST_PAGE, INCLUSION_NAMES, MORE_PAGE, holidayParams, type HolidayCard, type HolidayFacets, type HolidayPage, type HolidayQuery } from "@/lib/holiday-filters";
import "./holiday-explorer.css";
import { cleanSearchQuery, locationSearchError, sanitiseLocationInput } from "@/components/common/travel-form-validation";

type Filters = { q: string; budget: number; category: string; durations: string[]; inclusions: string[]; savedOnly: boolean; destination: string; hideSoldOut: boolean };
const INCLUSION_ICONS = { Flights: Plane, Hotels: BedDouble, Meals: Utensils, Transfers: Car, Sightseeing: Compass } as const;
const normalise = (value: string) => value.trim().toLowerCase();
const hiddenTag = (t: string) => t === "usd" || t.startsWith("usd:");

async function fetchPage(query: HolidayQuery, page: number, pageSize: number): Promise<HolidayPage> {
  const params = holidayParams(query);
  params.set("page", String(page));
  params.set("pageSize", String(pageSize));
  const res = await fetch(`/api/holidays?${params}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`holidays -> ${res.status}`);
  return (await res.json()) as HolidayPage;
}

/**
 * The holiday list. The server filters, sorts and pages: the first FIRST_PAGE holidays arrive with the page, and
 * "Load more" adds MORE_PAGE at a time, so the whole catalogue is never loaded into the browser.
 */
export function HolidayExplorer({ initialItems, initialTotal, unavailable, facets, initial }: { initialItems: HolidayCard[]; initialTotal: number; unavailable: boolean; facets: HolidayFacets | null; initial: { q: string; budget?: string; sort: string; category: string; destination: string; hideSoldOut: boolean; durations: string; inclusions: string; savedOnly: boolean; view: "grid" | "list" } }) {
  const maxBudget = facets?.maxBudget ?? 0;
  const themes = facets?.themes ?? [];
  const categories = ["All", ...(initial.category && !themes.includes(normalise(initial.category)) ? [normalise(initial.category)] : []), ...themes];
  const inclusionTypes = INCLUSION_NAMES.map((name) => ({ name, icon: INCLUSION_ICONS[name], count: facets?.inclusions[name] ?? 0 })).filter((type) => type.count > 0);
  const defaults: Filters = { q: "", budget: maxBudget, category: "All", durations: [], inclusions: [], savedOnly: false, destination: "", hideSoldOut: false };
  const start: Filters = { ...defaults, q: initial.q, budget: initial.budget !== undefined && Number.isFinite(Number(initial.budget)) ? Math.min(maxBudget, Math.max(0, Number(initial.budget))) : maxBudget, category: initial.category || "All", destination: initial.destination, hideSoldOut: initial.hideSoldOut, durations: initial.durations.split(",").filter((v) => DURATIONS.some((d) => d.id === v)), inclusions: initial.inclusions.split(",").filter((name) => (INCLUSION_NAMES as readonly string[]).includes(name)), savedOnly: initial.savedOnly };
  const [draft, setDraft] = useState<Filters>(start);
  const [applied, setApplied] = useState<Filters>(start);
  const [sort, setSort] = useState(initial.sort);
  const [view, setView] = useState<"grid" | "list">(initial.view);
  const [saved, setSaved] = useState<string[]>([]);
  const [queryError, setQueryError] = useState<string>();
  const [items, setItems] = useState(initialItems);
  const [total, setTotal] = useState(initialTotal);
  // A saved-holidays view starts empty and waits for this browser's saved list.
  const [loading, setLoading] = useState(initial.savedOnly);
  const [failed, setFailed] = useState(unavailable);
  const latest = useRef(0);

  /** Reads holidays for the filters: the first page replaces the list, "more" adds the next batch to it. */
  async function run(filters: Filters, order: string, savedIds: string[], more = false) {
    const ticket = ++latest.current;
    if (filters.savedOnly && !savedIds.length) { setItems([]); setTotal(0); setFailed(false); setLoading(false); return; }
    setLoading(true);
    try {
      const query: HolidayQuery = {
        q: filters.q.trim(),
        budget: maxBudget > 0 && filters.budget < maxBudget ? filters.budget : undefined,
        tags: filters.category === "All" ? "" : normalise(filters.category),
        destination: filters.destination,
        hideSoldOut: filters.hideSoldOut,
        durations: filters.durations,
        inclusions: filters.inclusions,
        ids: filters.savedOnly ? savedIds.slice(0, 100) : [],
        sort: order,
      };
      // FIRST_PAGE is a multiple of MORE_PAGE, so the next batch is the next page of MORE_PAGE.
      const got = more ? await fetchPage(query, Math.floor(items.length / MORE_PAGE) + 1, MORE_PAGE) : await fetchPage(query, 1, FIRST_PAGE);
      if (ticket !== latest.current) return;
      setItems((prev) => (more ? [...prev, ...got.items.filter((item) => !prev.some((p) => p.hit.id === item.hit.id))] : got.items));
      setTotal(got.total);
      setFailed(false);
    } catch {
      if (ticket === latest.current) setFailed(true);
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }

  useEffect(() => {
    let list: string[] = [];
    try { const value: unknown = JSON.parse(localStorage.getItem("anytymfly-saved-holidays") || "[]"); if (Array.isArray(value)) list = value.filter((v): v is string => typeof v === "string"); } catch { /* Local storage is optional. */ }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate optional client-only saved choices
    setSaved(list);
    if (initial.savedOnly) void run(start, initial.sort, list);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival: a saved-holidays link needs this browser's list
  }, []);
  function save(id: string) {
    const next = saved.includes(id) ? saved.filter((v) => v !== id) : [...saved, id];
    setSaved(next);
    try { localStorage.setItem("anytymfly-saved-holidays", JSON.stringify(next)); } catch { /* Keep selections for this visit. */ }
    // In the saved-holidays view an unsaved holiday leaves the list straight away.
    if (applied.savedOnly && !next.includes(id)) { setItems((prev) => prev.filter((item) => item.hit.id !== id)); setTotal((t) => Math.max(0, t - 1)); }
  }
  function syncUrl(filters: Filters, order = sort, layout = view) {
    const params = new URLSearchParams({ type: "package" });
    if (filters.q.trim()) params.set("q", filters.q.trim());
    if (maxBudget > 0 && filters.budget < maxBudget) params.set("maxPrice", String(filters.budget));
    if (filters.category !== "All") params.set("tags", filters.category);
    if (filters.destination) params.set("destination", filters.destination);
    if (filters.hideSoldOut) params.set("hideSoldOut", "on");
    if (filters.durations.length) params.set("durations", filters.durations.join(","));
    if (filters.inclusions.length) params.set("inclusions", filters.inclusions.join(","));
    if (filters.savedOnly) params.set("saved", "1");
    if (order !== "relevance") params.set("sort", order);
    if (layout !== "grid") params.set("view", layout);
    window.history.replaceState(null, "", `/search?${params}`);
  }
  function clear() { setDraft(defaults); setApplied(defaults); setQueryError(undefined); syncUrl(defaults); void run(defaults, sort, saved); }
  function check(field: "durations" | "inclusions", value: string, on: boolean) { setDraft((f) => ({ ...f, [field]: on ? [...f[field], value] : f[field].filter((v) => v !== value) })); }
  const [filtersOpen, setFiltersOpen] = useState(false);

  const destination = applied.destination.replaceAll("-", " ").replace(/\b\w/g, c => c.toUpperCase());
  const active = [applied.savedOnly && destination, (destination || applied.savedOnly) && applied.q, applied.category !== "All" && applied.category,
    ...applied.durations.map(id => DURATIONS.find(d => d.id === id)?.label), ...applied.inclusions,
    applied.savedOnly && "Saved", applied.hideSoldOut && "Available"].filter(Boolean);
  let coverIndex = 0;
  const covers = new Map<string, number>();
  return <div className="holiday-explorer">
    <header className="collection-title hx-shell">
      <div>
        <p><Compass size={17} aria-hidden /> Explore holidays</p>
        <h1>{applied.savedOnly ? "My shortlist" : destination || applied.q || "All journeys"}</h1>
      </div>
      <p aria-live="polite">{total} {total === 1 ? "itinerary" : "itineraries"}</p>
    </header>
    <div className="hx-shell hx-layout">
      <aside className="hx-sidebar">
        <div className="hx-filter-heading">
          <button type="button" className="hx-expand" aria-controls="hx-filters" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
            <Filter size={16} aria-hidden />{filtersOpen ? "Close options" : "Filters"}
          </button>
          <div className="hx-active">{active.map((label,i) => <span key={i}>{label}</span>)}</div>
          {(destination || applied.q || filtersOpen || active.length > 0) && <button type="button" onClick={clear}>Clear all</button>}
          <div className="hx-toolbar"><div><label>Sort by<select value={sort} onChange={(e) => { setSort(e.target.value); syncUrl(applied, e.target.value); void run(applied, e.target.value, saved); }}><option value="relevance">Recommended</option>{(facets?.anyRated || sort === "rating") && <option value="rating">Guest favourites</option>}<option value="duration">Fewest days</option></select></label><div className="hx-view" role="group" aria-label="Results layout"><button aria-label="Grid view" aria-pressed={view === "grid"} onClick={() => { setView("grid"); syncUrl(applied, sort, "grid"); }}><Grid2X2 size={19} /></button><button aria-label="List view" aria-pressed={view === "list"} onClick={() => { setView("list"); syncUrl(applied, sort, "list"); }}><List size={19} /></button></div></div></div>
        </div>
      <form id="hx-filters" data-open={filtersOpen} onSubmit={(e) => { e.preventDefault(); const error = locationSearchError(draft.q, true); setQueryError(error); if (error) return; const next = { ...draft, destination: draft.q.trim() !== applied.q.trim() ? "" : draft.destination, q: cleanSearchQuery(draft.q) }; setFiltersOpen(false); setDraft(next); setApplied(next); syncUrl(next); void run(next, sort, saved); }}>
        <div className="hx-filter-section"><label className="hx-filter-label" htmlFor="hx-q">Search destination</label><span className="hx-search"><Search size={16} aria-hidden /><input id="hx-q" value={draft.q} maxLength={200} onChange={(e) => { setDraft({ ...draft, q: sanitiseLocationInput(e.target.value) }); setQueryError(undefined); }} placeholder="Bali, Goa, Kerala..." aria-invalid={!!queryError} /></span>{queryError && <small className="mt-1 block text-xs text-danger" role="alert">{queryError}</small>}</div>
        {categories.length > 1 && <fieldset className="hx-filter-section"><legend className="hx-filter-label">Travel style</legend><div className="hx-chips">{categories.map((c) => <button type="button" className="hx-chip" key={c} aria-pressed={normalise(draft.category) === normalise(c)} onClick={() => setDraft({ ...draft, category: c })}>{c === "All" && <MapPin size={12} aria-hidden />}{c === "All" ? c : c.replace(/^./, (s) => s.toUpperCase())}</button>)}</div></fieldset>}
        <fieldset className="hx-filter-section"><legend className="hx-filter-label">Duration</legend><div className="hx-tiles">{DURATIONS.map((d) => { const count = facets?.durations[d.id] ?? 0; return <label className={`hx-tile${count ? "" : " is-empty"}`} key={d.id}><input type="checkbox" className="sr-only" checked={draft.durations.includes(d.id)} onChange={(e) => check("durations", d.id, e.target.checked)} /><span>{d.label}</span><small>{count} {count === 1 ? "itinerary" : "itineraries"}</small></label>; })}</div></fieldset>
        {inclusionTypes.length > 0 && <fieldset className="hx-filter-section"><legend className="hx-filter-label">Included services</legend><div className="hx-tiles">{inclusionTypes.map(({ name, icon: Icon, count }) => <label className="hx-tile" key={name}><input type="checkbox" className="sr-only" checked={draft.inclusions.includes(name)} onChange={(e) => check("inclusions", name, e.target.checked)} /><span><Icon size={14} aria-hidden />{name}</span><small>{count} {count === 1 ? "itinerary" : "itineraries"}</small></label>)}</div></fieldset>}
        <div className="hx-filter-section hx-toggles">
          <label className="hx-toggle"><span>Hide sold out</span><input type="checkbox" role="switch" checked={draft.hideSoldOut} onChange={(e) => setDraft({ ...draft, hideSoldOut: e.target.checked })} /></label>
          <label className="hx-toggle"><span><Heart size={14} aria-hidden />My shortlist<small>{saved.length}</small></span><input type="checkbox" role="switch" checked={draft.savedOnly} onChange={(e) => setDraft({ ...draft, savedOnly: e.target.checked })} /></label>
        </div>
        <button className="hx-action hx-apply" type="submit"><Filter size={16} aria-hidden />Update results</button>
      </form>
    </aside><section className="hx-results" aria-label="Holiday packages">
      <ActiveOfferBanner service="holidays" className="mb-4" note="Choose your travellers and select View quote to see eligible discounts before checkout." />
      {failed && !items.length ? <div className="hx-empty"><h2>Holidays are temporarily unavailable</h2><p>Please try again soon, or let us help plan your trip.</p><Link className="hx-action" href="/callback">Talk to an expert <ArrowRight size={15} /></Link></div> : loading && !items.length ? <div className="hx-empty" role="status"><Compass size={40} /><h2>Finding holidays…</h2></div> : !items.length ? <div className="hx-empty"><Compass size={40} /><h2>No matching holidays</h2><p>Try clearing a filter to discover more places.</p><button className="hx-action" onClick={clear}>Clear filters</button></div> : <div className={`hx-cards hx-cards-${view}${loading ? " is-loading" : ""}`} aria-busy={loading}>{items.map(({ hit, detail, departures: dates }) => {
        const category = detail?.tags.find((t) => normalise(t) !== "demo" && !hiddenTag(normalise(t)));
        const nextDate = dates?.filter((d) => d.status === "OPEN" && d.available > 0).sort((a, b) => a.date.localeCompare(b.date))[0];
        const badge = hit.soldOut ? "Sold out" : hit.lowStock ? "Few seats left" : applied.category !== "All" ? applied.category : category;
        const href = `/packages/${hit.slug}`;
        const isSaved = saved.includes(hit.id);
        const stops = detail?.highlights ?? [];
        const highlights = (stops.length > 3 ? [stops[0], stops[Math.floor(stops.length / 2)], stops[stops.length - 1]] : stops)
          .map(h => h.name);
        const photos = holidayCardPhotos(detail, hit.slug);
        // Reuse the least recently displayed cover once every available photo has appeared.
        const age = (i: number) => covers.get(photos[i].url) ?? -1;
        const start = photos.reduce((best, _, i) => age(i) < age(best) ? i : best, 0);
        if (photos[start]) covers.set(photos[start].url, coverIndex++);
        return (
          <article className="hx-card" key={hit.id}>
            <div className="hx-card-photo">
              <HolidayCardCarousel detail={detail} title={hit.title} slug={hit.slug} start={start} />
              <Link href={href} aria-label={`View ${hit.title}`} />
              {badge && <span className="hx-badge">{badge}</span>}
              <button type="button" className="hx-heart" aria-pressed={isSaved} aria-label={`${isSaved ? "Unsave" : "Save"} ${hit.title}`} onClick={() => save(hit.id)}>
                <Heart size={19} fill={isSaved ? "currentColor" : "none"} />
              </button>
            </div>
            <div className="hx-card-body">
              <div className="hx-meta">
                {(!destination || applied.savedOnly) && hit.destinationName && <span><MapPin size={14} aria-hidden />{hit.destinationName}</span>}
                {detail && <span><Clock size={14} aria-hidden />{detail.durationDays} days &middot; {detail.durationNights} nights</span>}
                {hit.rating != null && hit.ratingCount > 0 && <span><Star size={13} fill="currentColor" aria-hidden />{hit.rating.toFixed(1)} ({hit.ratingCount})</span>}
              </div>
              <h2><Link href={href}>{hit.title}</Link></h2>
            </div>
            {highlights.length > 0 && <p className="route-caption">{highlights.join("  \u00b7  ")}</p>}
            <div className="hx-card-bottom">
                <span><CalendarDays size={15} aria-hidden />{dates === null ? "Check availability" : nextDate ? date(nextDate.date) : dates?.length ? "No seats available" : "Ask about dates"}</span>
                <Link href={href} aria-label={`Explore ${hit.title}`}>View itinerary <ArrowRight size={16} aria-hidden /></Link>
            </div>
          </article>
        );
      })}</div>}
      {items.length > 0 && <div className="hx-more"><p aria-live="polite">Showing {items.length} of {total} {total === 1 ? "itinerary" : "itineraries"}</p>{items.length < total && <button type="button" className="hx-action hx-more-button" disabled={loading} onClick={() => void run(applied, sort, saved, true)}>{loading ? "Loading…" : `Load ${Math.min(MORE_PAGE, total - items.length)} more`}</button>}{failed && <p className="hx-more-error" role="alert">We couldn&apos;t load more holidays. Please try again.</p>}</div>}
    </section></div>
  </div>;
}
