"use client";

import { useState } from "react";
import { TrekkingIcon } from "@/components/experiences/trekking-icon";
import Link from "next/link";
import { ArrowRight, Bike, Briefcase, CalendarDays, CalendarRange, Camera, Clock3, Compass, Heart, House, Map, MapPin, Mountain, PartyPopper, Plus, Search, SlidersHorizontal, Star, Sun, Sunrise, Tent, Users, Zap, type LucideIcon } from "lucide-react";
import { Photo } from "@/components/common/media";
import type { Media, SearchHit } from "@/types/api";
import "./experience-explorer.css";
import { cleanSearchQuery, locationSearchError, sanitiseLocationInput, wholeRupeeError } from "@/components/common/travel-form-validation";

type Filters = { q: string; minPrice: string; maxPrice: string; sort: string; hideSoldOut: boolean };
type Trip = { id: string; title: string; location: string; summary: string; image: Media | null; price?: number; duration?: number; tags: string[]; soldOut: boolean; href: string; trek: boolean };
const staticPhoto = (file: string, alt: string): Media => ({ id: file, url: `/images/${file}`, alt, width: null, height: null, variants: [] });
const localPhoto = (name: string, alt: string): Media => staticPhoto(`${name}.jpg`, alt);
const trekKey = (value: string) => value.toLowerCase().replace(/[^a-z]/g, "");
// Our photos of the Western Ghats treks, shown until a cover photo is uploaded in the admin portal.
const TREK_PHOTOS = [["kumara", "kumara-parvatha-user"], ["kudremukh", "kudremukha"], ["bandaje", "bandaje-falls"]] as const;

const CATEGORIES = [
  ["one-day-trips", "Day escapes", "Out in the morning, home by night: easy escapes close to the city."],
  ["sunrise-treks", "Dawn hikes", "Early starts and summit views as the sun comes up."],
  ["two-days-trip", "Weekend adventures", "A full weekend away with one night under the stars."],
  ["three-day-outing", "Three-day breaks", "Long weekends with time to slow down and explore."],
  ["himalayan-treks", "Himalayan trails", "High-altitude trails, snow peaks and big mountain days."],
  ["domestic-tours", "India tours", "Handpicked journeys across India, planned end to end."],
  ["night-camping", "Camp under the stars", "Campfires, tents and a sky full of stars."],
  ["rooms-villa", "Villa stays", "Comfortable stays, from cosy rooms to private villas."],
  ["photoshoot", "Photo walks", "Beautiful locations and a plan for the perfect shots."],
  ["adventure-sports", "Outdoor thrills", "Paragliding, rafting, zip-lines and other thrills."],
  ["cycling", "Cycle routes", "Scenic rides on trails, roads and countryside lanes."],
  ["bike-trips", "Motorbike rides", "Open roads and mountain passes on two wheels."],
  ["special-events", "Celebrations", "Celebrations and one-off experiences made to order."],
  ["corporate-outing", "Team retreats", "Team trips and offsites that people actually enjoy."],
] as const;
/** Older categories: no tile any more, but a trip tagged with one still gets its proper name. */
const OLDER_CATEGORIES = [["trekking", "Trekking"], ["solo-travel", "Solo travel"], ["adventure", "Adventure"], ["wildlife", "Wildlife"], ["water-sports", "Water sports"], ["cultural", "Cultural"]] as const;
const CATEGORY_ICONS: Record<string, LucideIcon> = {
  "one-day-trips": Sun, "sunrise-treks": Sunrise, "two-days-trip": CalendarDays, "three-day-outing": CalendarRange, "himalayan-treks": Mountain, "domestic-tours": Map, "night-camping": Tent,
  "rooms-villa": House, photoshoot: Camera, "adventure-sports": Zap, cycling: Bike, "bike-trips": Bike, "special-events": PartyPopper, "corporate-outing": Briefcase,
};
const FIRST_CATEGORIES = 5;
const tagKey = (value: string) => value.toLowerCase().replace(/[^a-z]/g, "");
/** Tags people type in the admin portal that mean one of the categories ("Culture" is the Cultural tile). */
const TAG_ALIASES: Record<string, string> = { culture: "cultural", watersport: "watersports", solo: "solotravel" };
const inCategory = (tags: string[], category: string) => tags.some((t) => (TAG_ALIASES[tagKey(t)] ?? tagKey(t)) === tagKey(category));
const labelFor = (value: string) => [...CATEGORIES, ...OLDER_CATEGORIES].find(([slug]) => tagKey(slug) === tagKey(value))?.[1];
const tagLabel = (value: string) => labelFor(value) ?? value;
const inr = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);

/**
 * One tile per category: how many experiences it has and the lowest price. Its picture is the category's own image when
 * one is in /images, otherwise a cover from one of its experiences (a different one per tile where possible).
 */
const categoryFallbacks: Record<string, string> = {
  "one-day-trips": "bandaje-falls.jpg", "sunrise-treks": "kumara-parvatha.jpg",
  "two-days-trip": "india-western-ghats.webp", "three-day-outing": "india-sikkim.webp",
  "himalayan-treks": "india-himachal.webp", "domestic-tours": "india-rajasthan.webp",
  "night-camping": "india-ladakh.webp", "rooms-villa": "holidays/maldives-1.webp",
  photoshoot: "india-goa.webp", "adventure-sports": "india-kashmir.webp",
  cycling: "kudremukha.jpg", "bike-trips": "guides/grindelwald.webp",
  "special-events": "events/tomorrowland-thailand-2026-stage.jpg", "corporate-outing": "guides/alleppey.webp",
};

function buildCategories(trips: Trip[], images: Record<string, string>) {
  const used = new Set<string>();
  return CATEGORIES.map(([slug, label, blurb]) => {
    const items = trips.filter((trip) => inCategory(trip.tags, slug));
    const prices = items.flatMap((trip) => (trip.price === undefined ? [] : [trip.price]));
    const own = images[slug];
    const image = own ? staticPhoto(own, label) : ((items.find((trip) => trip.image && !used.has(trip.image.url)) ?? items.find((trip) => trip.image))?.image ?? null);
    if (image) used.add(image.url);
    return { slug, label, blurb, count: items.length, from: prices.length ? Math.min(...prices) : undefined, image: image ?? staticPhoto(categoryFallbacks[slug], label), href: `/search?type=experience&tags=${slug}` };
  });
}

function buildTrips(experiences: SearchHit[]): Trip[] {
  const trips = experiences.map((hit): Trip => {
    const trek = TREK_PHOTOS.find(([key]) => trekKey(hit.slug).includes(key) || trekKey(hit.title).includes(key));
    let image = hit.image ?? null;
    if (image && /google\.[^/]+\/search/.test(image.url)) image = null;
    if (!image && trek) image = localPhoto(trek[1], hit.title);
    return { id: hit.id, title: hit.title, location: hit.destinationName ?? "Explore", summary: hit.summary ?? "Discover this experience and explore upcoming departures.", image, price: hit.priceFromPaise, duration: hit.durationHours, tags: hit.tags ?? [], soldOut: hit.soldOut, href: `/experiences/${encodeURIComponent(hit.slug)}`, trek: !!trek };
  });
  // The Western Ghats treks lead the page.
  return [...trips.filter((trip) => trip.trek), ...trips.filter((trip) => !trip.trek)];
}

/** `loading` draws the page itself (hero, filters, category tabs) with no results, as the backdrop for the loader. */
export function ExperienceExplorer({ experiences, categoryImages = {}, showAllCategories: expandCategories = false, unavailable, initial, tag = "", loading = false }: { experiences: SearchHit[]; /** Open with every category showing (the navbar's View more). */ showAllCategories?: boolean; /** Category slug → file in /images for its tile. */ categoryImages?: Record<string, string>; unavailable: boolean; initial: Filters; tag?: string; loading?: boolean }) {
  const [draft, setDraft] = useState(initial);
  const [filters, setFilters] = useState(initial);
  const [saved, setSaved] = useState<string[]>([]);
  const [errors, setErrors] = useState<Partial<Record<"q" | "minPrice" | "maxPrice", string | undefined>>>({});
  // The landing page shows the first five categories and a sixth tile that reveals the rest.
  const [showAllCategories, setShowAllCategories] = useState(expandCategories);
  const all = buildTrips(experiences);
  const trips = all.filter((trip) => {
    const search = `${trip.title} ${trip.location} ${trip.summary}`.toLowerCase();
    if (!search.includes(filters.q.trim().toLowerCase())) return false;
    if (tag && !inCategory(trip.tags, tag)) return false;
    if (filters.hideSoldOut && trip.soldOut) return false;
    if (filters.minPrice && (trip.price === undefined || trip.price < Number(filters.minPrice) * 100)) return false;
    if (filters.maxPrice && (trip.price === undefined || trip.price > Number(filters.maxPrice) * 100)) return false;
    return true;
  }).sort((a, b) => {
    if (filters.sort === "price_asc") return (a.price ?? Infinity) - (b.price ?? Infinity);
    if (filters.sort === "price_desc") return (b.price ?? -Infinity) - (a.price ?? -Infinity);
    if (filters.sort === "duration") return (a.duration ?? Infinity) - (b.duration ?? Infinity);
    return 0;
  });
  const trekking = tagKey(tag) === tagKey("trekking");
  // With no category and no search, the page offers the categories instead of every experience.
  const landing = !tag && !filters.q.trim() && !filters.minPrice && !filters.maxPrice;
  function apply(next: Filters) {
    setFilters(next);
    const query = new URLSearchParams({ type: "experience" });
    for (const key of ["q", "minPrice", "maxPrice", "sort"] as const) if (next[key]) query.set(key, next[key]);
    if (next.hideSoldOut) query.set("hideSoldOut", "on");
    if (tag) query.set("tags", tag);
    window.history.replaceState(null, "", `/search?${query}`);
  }
  const update = (key: keyof Filters, value: string | boolean) => setDraft((current) => ({ ...current, [key]: value }));
  return <div className={`experience-dashboard${landing ? " is-landing" : ""}`}>
    <header className="ex-hero"><div className="ex-shell"><p className="ex-eyebrow">Activity guide</p><h1>Choose your <span>adventure</span></h1><p className="ex-subtitle">From a morning hike to a weekend in the mountains.</p><Link href="/search?type=experience&tags=trekking" className="ex-hero-cta">Browse trekking routes<ArrowRight size={17} aria-hidden /></Link></div></header>
    <div className={`ex-shell ex-layout${landing ? " is-landing" : ""}`}>
      {landing ? <section className="ex-results" aria-label="Experience categories">
        {!loading && unavailable && <p className="ex-notice" role="status">Some experiences could not be loaded just now.<> <button type="button" className="ex-retry" onClick={() => window.location.reload()}>Try again</button></></p>}
        {!loading && (() => {
          const categories = buildCategories(all, categoryImages);
          const visible = showAllCategories ? categories : categories.slice(0, FIRST_CATEGORIES);
          return <>
            <nav className="ex-tiles" aria-label="Explore experiences by category">{visible.map(({ slug, label, blurb, count, from, image, href }) => {
              const Icon = CATEGORY_ICONS[slug] ?? Compass;
              return <Link key={slug} href={href} className="ex-tile">
                <Photo media={image} seed={slug} className="ex-tile-media" /><div className="ex-tile-shade" />
                <div className="ex-tile-body"><span className="ex-tile-icon"><Icon strokeWidth={1.6} aria-hidden /></span><h2>{label}</h2><p className="ex-tile-blurb">{blurb}</p>
                  <p className="ex-tile-meta"><span className="ex-tile-meta-icon"><Users aria-hidden /></span>{count ? <>{count} {count === 1 ? "experience" : "experiences"}{from !== undefined && <> · from <strong>{inr(from)}</strong></>}</> : "Coming soon"}</p></div>
                <span className="ex-tile-arrow" aria-hidden><ArrowRight /></span>
              </Link>;
            })}
              {!showAllCategories && categories.length > FIRST_CATEGORIES && <button type="button" className="ex-tile ex-tile-more" onClick={() => setShowAllCategories(true)} aria-expanded={false}>
                <span className="ex-tile-icon"><Plus strokeWidth={1.6} aria-hidden /></span><h2>Show more</h2><p className="ex-tile-blurb">{categories.length - FIRST_CATEGORIES} more categories to explore</p>
              </button>}
            </nav>
            {showAllCategories && <p className="ex-tiles-less"><button type="button" onClick={() => setShowAllCategories(false)}>Show fewer categories</button></p>}
          </>;
        })()}
      </section> : <>
      <aside className="ex-filters"><div className="ex-filter-title"><h2><SlidersHorizontal size={16} /> Refine</h2><button type="button" onClick={() => { const empty = { q: "", minPrice: "", maxPrice: "", sort: "relevance", hideSoldOut: false }; setDraft(empty); apply(empty); }}>Clear all</button></div>
        <form role="search" noValidate onSubmit={(event) => { event.preventDefault(); const nextErrors = { q: locationSearchError(draft.q, true), minPrice: wholeRupeeError(draft.minPrice, "Minimum budget"), maxPrice: wholeRupeeError(draft.maxPrice, "Maximum budget") }; if (!nextErrors.minPrice && !nextErrors.maxPrice && draft.minPrice && draft.maxPrice && Number(draft.minPrice) > Number(draft.maxPrice)) nextErrors.maxPrice = "Maximum budget must be at least the minimum."; setErrors(nextErrors); if (Object.values(nextErrors).some(Boolean)) return; const next = { ...draft, q: cleanSearchQuery(draft.q) }; setDraft(next); apply(next); }}>
          <label htmlFor="ex-search">Search</label><div className="ex-search-input"><Search size={16} /><input id="ex-search" name="q" value={draft.q} maxLength={200} onChange={(e) => { update("q", sanitiseLocationInput(e.target.value)); setErrors((current) => ({ ...current, q: undefined })); }} placeholder="Destination or trek" aria-invalid={!!errors.q} /></div>{errors.q && <small className="block text-xs text-danger" role="alert">{errors.q}</small>}
          <label htmlFor="ex-type">Type</label><select id="ex-type" value="experience" onChange={() => {}}><option value="experience">Experiences</option></select>
          <label htmlFor="ex-min">Budget (INR)</label><div className="ex-price-range"><input id="ex-min" aria-label="Minimum price in rupees" type="text" inputMode="numeric" value={draft.minPrice} onChange={(e) => { update("minPrice", e.target.value.replace(/\D/gu, "")); setErrors((current) => ({ ...current, minPrice: undefined, maxPrice: undefined })); }} placeholder="Min" aria-invalid={!!errors.minPrice} /><input aria-label="Maximum price in rupees" type="text" inputMode="numeric" value={draft.maxPrice} onChange={(e) => { update("maxPrice", e.target.value.replace(/\D/gu, "")); setErrors((current) => ({ ...current, maxPrice: undefined })); }} placeholder="Max" aria-invalid={!!errors.maxPrice} /></div>{(errors.minPrice || errors.maxPrice) && <small className="block text-xs text-danger" role="alert">{errors.minPrice ?? errors.maxPrice}</small>}
          <label htmlFor="ex-sort">Sort by</label><select id="ex-sort" value={draft.sort} onChange={(e) => update("sort", e.target.value)}><option value="relevance">Best match</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option><option value="duration">Duration</option></select>
          <label className="ex-checkbox"><input type="checkbox" checked={draft.hideSoldOut} onChange={(e) => update("hideSoldOut", e.target.checked)} /> Hide sold out</label>
          <button type="submit" className="ex-submit"><Search size={16} /> Search experiences</button>
        </form>
      </aside>
      <section className="ex-results" aria-label="Activities">{!loading && <div className="ex-results-heading" aria-live="polite"><h2>{trekking && <TrekkingIcon size={40} className="ex-heading-icon" />}{trips.length} {tag ? `${tagLabel(tag)} ` : ""}{trips.length === 1 ? "experience" : "experiences"} to explore</h2><p>Find your next escape</p></div>}
        {!loading && unavailable && <p className="ex-notice" role="status">Some experiences could not be loaded just now.<><button type="button" className="ex-retry" onClick={() => window.location.reload()}>Try again</button></></p>}
        {!loading && <div className="ex-grid">{trips.map((trip) => <article className="ex-card" key={trip.id}>
          <div className="ex-photo-wrap"><Link href={trip.href} aria-label={`Explore ${trip.title}`}><Photo media={trip.image} seed={trip.id} className="ex-photo" /></Link><span className="ex-category"><Compass size={13} /> Experience</span><button type="button" aria-label={`${saved.includes(trip.id) ? "Unsave" : "Save"} ${trip.title}`} aria-pressed={saved.includes(trip.id)} className="ex-save" onClick={() => setSaved((current) => current.includes(trip.id) ? current.filter((id) => id !== trip.id) : [...current, trip.id])}><Heart size={19} fill={saved.includes(trip.id) ? "currentColor" : "none"} /></button></div>
          <div className="ex-card-body"><p className="ex-location"><MapPin size={13} /> {trip.location}</p><h3><Link href={trip.href}>{trip.title}</Link></h3><p className="ex-description">{trip.summary}</p><div className="ex-facts"><span><Clock3 size={14} /> {trip.duration ? `${trip.duration} hours` : "Dates on enquiry"}</span>{trip.tags.slice(0, 1).map((tag) => <span key={tag}><Mountain size={14} /> {tagLabel(tag)}</span>)}</div>
          <div className="ex-price">{trip.soldOut && <span className="ex-status">Sold out</span>}<div><small>{trip.price === undefined ? "LET’S PLAN IT" : "FROM"}</small><strong>{trip.price === undefined ? "Price on enquiry" : inr(trip.price)}</strong></div></div>
          <Link className="ex-card-cta" href={trip.href}>View experience<ArrowRight size={15} /></Link></div>
        </article>)}</div>}
        {!loading && trips.length === 0 && <div className="ex-empty"><Search size={26} /><h3>No experiences match these filters</h3><p>Try another destination, another category or a wider budget.</p></div>}
        <p className="ex-catalogue-note"><Star size={13} /> Confirm dates, inclusions and pricing with our team before booking.</p>
      </section>
      </>}
    </div>
    <details className="ex-shell ex-credits"><summary>Destination photo credits</summary><p>Photos displayed with a layout crop. <a href="https://commons.wikimedia.org/wiki/File:Kudremukh_Peak_Closer.jpg">Kudremukha: Prashanthmuthyalanaidu</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>. <a href="https://commons.wikimedia.org/wiki/File:Bandaje_falls.jpg">Bandaje Falls: Sumesh Always</a> · Public domain. Kumara Parvatha photo supplied by Raah. Experiences banner is an AI-generated landscape illustration.</p></details>
  </div>;
}
