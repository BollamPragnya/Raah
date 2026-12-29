"use client";

import { useState } from "react";
import Link from "next/link";
import { BackLink } from "@/components/ui/kit";
import { ArrowRight, Heart, MapPin, Mountain, Search, Snowflake, Sun, TreePine, Umbrella } from "lucide-react";
import { DestinationPhoto } from "@/components/destinations/destination-photo";
import type { DestinationSummary } from "@/types/api";
import { locationSearchError, sanitiseLocationInput } from "@/components/common/travel-form-validation";
import { destinationFallbackVisual, destinationRegions, destinationVisual, type DestinationRegion } from "@/lib/destination-visuals";
import "./india-explorer.css";

const highlights: Record<string, { category: string; description: string; season: string; image: string; icon: typeof Mountain; seasonIcon: typeof Sun }> = {
  sikkim: { category: "Mountains", description: "Snowy peaks, serene lakes and breathtaking landscapes", season: "Oct – May", image: "india-sikkim", icon: Mountain, seasonIcon: Sun },
  "western-ghats": { category: "Nature", description: "Misty hills, dense forests and unforgettable treks", season: "Sep – Feb", image: "india-western-ghats", icon: TreePine, seasonIcon: Sun },
  goa: { category: "Beaches", description: "Sun, sand, nightlife and water adventures", season: "Oct – Mar", image: "india-goa", icon: Umbrella, seasonIcon: Sun },
  "himachal-pradesh": { category: "Adventure", description: "Majestic mountains, valleys and thrilling experiences", season: "Oct – Mar", image: "india-himachal", icon: Mountain, seasonIcon: Snowflake },
};
const featuredOrder = ["sikkim", "western-ghats", "goa", "himachal-pradesh"];

export function DestinationRegionExplorer({ destinations, unavailable, initialQuery, initialSort, region }: { destinations: DestinationSummary[]; unavailable: boolean; initialQuery: string; initialSort: string; region: DestinationRegion }) {
  const config = destinationRegions[region];
  const [query, setQuery] = useState(initialQuery);
  const [sort, setSort] = useState(initialSort);
  const [saved, setSaved] = useState<string[]>([]);
  const queryError = locationSearchError(query, true);
  const effectiveQuery = queryError ? "" : query.trim().toLowerCase();
  const shown = destinations.filter((destination) => `${destination.name} ${destination.region ?? ""} ${destination.summary ?? ""} ${highlights[destination.slug]?.category ?? ""}`.toLowerCase().includes(effectiveQuery)).sort((a, b) => {
    if (sort === "name_asc") return a.name.localeCompare(b.name);
    if (sort === "name_desc") return b.name.localeCompare(a.name);
    const position = (slug: string) => featuredOrder.includes(slug) ? featuredOrder.indexOf(slug) : featuredOrder.length;
    return position(a.slug) - position(b.slug) || a.name.localeCompare(b.name);
  });
  function updateUrl(q: string, order: string) {
    const params = new URLSearchParams({ category: region });
    if (q.trim()) params.set("q", q.trim());
    if (order !== "recommended") params.set("sort", order);
    window.history.replaceState(null, "", `/destinations?${params}`);
  }
  return <div className="india-explorer">
    <header className="ix-hero" style={{ backgroundImage: `linear-gradient(90deg, #f3faffed, #f3faff88 35%, #f3faff00 65%), url('${config.banner}')` }}><div className="ix-shell ix-intro"><p className="ix-eyebrow">Travel atlas</p><h1>{region === "india" ? "Regions of India" : region === "islands" ? "Island retreats" : "Beyond India"}</h1><p className="ix-subtitle">{config.subtitle}</p></div></header>
    <div className="ix-shell ix-content">
      <form role="search" className="ix-toolbar" onSubmit={(event) => { event.preventDefault(); if (!queryError) updateUrl(query, sort); }}><label className="ix-search"><Search size={19} aria-hidden /><span className="sr-only">Search {config.title} destinations</span><input type="search" maxLength={200} placeholder={`Search ${config.title} destinations...`} value={query} onChange={(event) => { const next = sanitiseLocationInput(event.target.value); setQuery(next); if (!locationSearchError(next, true)) updateUrl(next, sort); }} aria-invalid={!!queryError} />{queryError && <small className="text-xs text-danger" role="alert">{queryError}</small>}</label><div className="ix-sort"><label htmlFor="ix-sort">Sort by</label><select id="ix-sort" value={sort} onChange={(event) => { setSort(event.target.value); if (!queryError) updateUrl(query, event.target.value); }}><option value="recommended">Recommended</option><option value="name_asc">Name: A to Z</option><option value="name_desc">Name: Z to A</option></select></div></form>
      <section id="destination-results" aria-label={`${config.title} destinations`} className="ix-grid">{shown.map((destination) => {
        const info = highlights[destination.slug];
        const CategoryIcon = info?.icon ?? MapPin;
        const SeasonIcon = info?.seasonIcon ?? Sun;
        return <article className="ix-card" key={destination.id}>
          <Link className="ix-card-link" href={`/destinations/${destination.slug}?region=${region}`}>
            <DestinationPhoto media={destinationVisual(destination)} fallback={destinationFallbackVisual(destination)} className="ix-photo" />
            <div className="ix-shade" /><span className="ix-badge"><CategoryIcon size={14} />{info?.category ?? "Explore"}</span>
            <div className="ix-card-body"><h2>{destination.name}</h2><p>{info?.description ?? destination.summary ?? `Discover your next escape in ${destination.name}.`}</p><div className="ix-card-meta"><span><MapPin size={16} />{destination.country}</span>{info && <span className="ix-season" title="Suggested travel season"><SeasonIcon size={17} />{info.season}</span>}</div></div><span className="ix-card-arrow" aria-hidden><ArrowRight size={21} /></span>
          </Link><button type="button" className="ix-save" aria-label={`${saved.includes(destination.id) ? "Unsave" : "Save"} ${destination.name}`} aria-pressed={saved.includes(destination.id)} onClick={() => setSaved((current) => current.includes(destination.id) ? current.filter((id) => id !== destination.id) : [...current, destination.id])}><Heart size={20} fill={saved.includes(destination.id) ? "currentColor" : "none"} /></button>
        </article>;
      })}</section>
      {(unavailable || shown.length === 0) && <div className="ix-empty"><Search size={25} /><h2>{unavailable ? "Destinations are temporarily unavailable" : "No destinations match your search"}</h2><p>{unavailable ? "Please try again shortly, or ask our team to help plan your trip." : "Try a destination name or search for mountains, nature or beaches."}</p>{!unavailable && <button type="button" onClick={() => { setQuery(""); updateUrl("", sort); }}>Clear search</button>}<Link href={`/callback?interest=${encodeURIComponent(config.title)}&type=destination`}>Talk to a consultant <ArrowRight size={14} /></Link></div>}
      <div className="ix-footer"><BackLink href="/destinations">Choose a region</BackLink><p aria-live="polite">{shown.length} {shown.length === 1 ? "destination" : "destinations"} to explore</p></div>
      <details className="ix-image-note"><summary>Travel inspiration & images</summary><p>Banner and featured card images are AI-generated travel illustrations. Seasons are suggested travel windows; confirm local conditions and departure availability before booking.</p></details>
    </div>
  </div>;
}
