"use client";
import Image from "next/image";
import Link from "next/link";
import { linkVisible, type ServiceMap } from "@/lib/service-routes";
import "@/components/common/travel-intro.css";
import { useState } from "react";
import { CalendarDays, ArrowRight, ArrowUpRight, Headphones, LayoutGrid, List, MapPin, Search,  Tag, Luggage, Palmtree, Ship, Ticket, Heart, Users, Mountain, PawPrint, Globe2, RotateCcw } from "lucide-react";
import { OfferCard, type OfferItem } from "./deal-card";
import { OfferStrip } from "./offer-strip";
import type { ServiceOfferCard } from "@/types/offers";
import "./offers.css";
import { cleanSearchQuery, locationSearchError, sanitiseLocationInput } from "@/components/common/travel-form-validation";
const categories = [
  { label: "All deals", icon: LayoutGrid, key: "all" }, { label: "Holiday Packages", icon: Palmtree, key: "package" },
  { label: "Cruises", icon: Ship, key: "cruise" }, { label: "Experiences", icon: Ticket, key: "experience" },
  { label: "Honeymoon", icon: Heart, key: "honeymoon" }, { label: "Family", icon: Users, key: "family" },
  { label: "Beach", icon: Palmtree, key: "beach" }, { label: "Adventure", icon: Mountain, key: "adventure" },
  { label: "Wildlife", icon: PawPrint, key: "wildlife" }, { label: "International", icon: Globe2, key: "international" },
];
const sections = [{ type: "package", title: "Holiday packages", subtitle: "Trips at special reduced prices." }, { type: "cruise", title: "Cruises", subtitle: "A little more ocean. A little less to pay." }, { type: "experience", title: "Experiences", subtitle: "Make memories at a special price." }];
const thematic: Record<string, RegExp> = { honeymoon: /honeymoon|romantic|couples/i, family: /family|children|kids/i, beach: /beach|island|coast|maldives|goa/i, adventure: /adventure|trek|hike|rafting|mountain/i, wildlife: /wildlife|safari|national park/i, international: /international|maldives|bali|thailand|dubai|singapore|europe|switzerland/i };
const initial = { destination: "", type: "", duration: "", budget: "" };
export function OffersExplorer({ services, offers, unavailable, bannerOffers = [] }: { services: ServiceMap; offers: OfferItem[]; unavailable: boolean; bannerOffers?: ServiceOfferCard[] }) {
  const [category, setCategory] = useState("all");
  const [draft, setDraft] = useState(initial);
  const [filters, setFilters] = useState(initial);
  const [sort, setSort] = useState("price");
  const [view, setView] = useState("grid");
  const [destinationError, setDestinationError] = useState<string>();
  const best = Math.max(0, ...offers.map(o => o.discountPercent));
  const filtered = offers.filter(o => {
    const text = `${o.title} ${o.destination} ${o.summary ?? ""}`;
    const amount = Number(o.duration?.match(/\d+/)?.[0]);
    const days = o.type === "experience" ? amount / 24 : amount;
    return (category === "all" || category === o.type || thematic[category]?.test(text)) &&
      (!filters.destination || text.toLowerCase().includes(filters.destination.toLowerCase().trim())) &&
      (!filters.type || o.type === filters.type) && (!filters.duration || (Number.isFinite(days) && (filters.duration === "short" ? days <= 3 : filters.duration === "medium" ? days >= 4 && days <= 7 : days >= 8))) &&
      (!filters.budget || o.pricePaise <= Number(filters.budget) * 100);
  }).sort((a,b) => sort === "discount" ? b.discountPercent - a.discountPercent : sort === "high" ? b.pricePaise - a.pricePaise : a.pricePaise - b.pricePaise);
  function reset() { setCategory("all"); setFilters(initial); setDraft(initial); setDestinationError(undefined); }
  const hasDeals = offers.length > 0 || bannerOffers.length > 0;
  const links = [
    { icon: Palmtree, title: "Holiday packages", href: "/search?type=package" },
    { icon: Ticket, title: "Experiences", href: "/search?type=experience" },
    { icon: Headphones, title: "Talk to a planner", href: "/callback?interest=Travel%20offers" },
  ].filter(item => linkVisible(services, item.href));

  return <div className="offers-page">
    <div className="travel-calendar">
      <header className="travel-intro">
        <div className="travel-copy">
          <p className="travel-eyebrow"><Tag size={19} aria-hidden /> Travel deals</p>
          <h1>Special <span>offers</span></h1>
          <p className="travel-summary">
            {best > 0 ? `Save up to ${best}% on selected trips. Explore the latest offers and check dates before you book.`
              : hasDeals ? "Explore the latest travel offers and see which trips qualify."
              : "Have a destination in mind? Share your dates with a travel planner to find offers that fit your trip."}
          </p>
          <Link className="travel-action" href={hasDeals ? "#deals" : "/callback?interest=Travel%20offers"}>
            {hasDeals ? "Browse offers" : "Ask about offers"} <ArrowRight size={18} aria-hidden />
          </Link>
        </div>
        <div className="travel-ticket">
          <div className="travel-photo">
            <Image src="/images/holiday-banners/maldives-hq.webp" fill priority unoptimized alt="Maldives island getaway" />
          </div>
          <ul aria-label="Travel offer categories">
            <li><Palmtree aria-hidden />Holidays</li>
            <li><Ship aria-hidden />Cruises</li>
            <li><Ticket aria-hidden />Experiences</li>
          </ul>
        </div>
      </header>
      {!hasDeals && (
        <section className="travel-options">
          <h2>Where to next?</h2>
          <p>{unavailable ? "We could not load the offers. Try again later or ask a planner for help." : "There are no active offers right now. Explore trips or ask a planner about upcoming deals."}</p>
          <div>
            {links.map(({ icon: Icon, title, href }) => (
              <Link key={href} href={href}><Icon aria-hidden />{title}<ArrowUpRight aria-hidden /></Link>
            ))}
          </div>
        </section>
      )}
      {hasDeals && <div id="deals" className="scroll-mt-32">
        {bannerOffers.length > 0 && <OfferStrip offers={bannerOffers} title="Current offers" />}
        {offers.length > 0 && <>
          <div className="offers-search-panel">
            <div className="offers-categories" aria-label="Offer categories">{categories.map(({label,icon: Icon,key}) => <button key={key} type="button" aria-pressed={category === key} onClick={() => setCategory(key)}><Icon size={19} />{label}</button>)}</div>
            <form className="offers-search" onSubmit={e => { e.preventDefault(); const error = locationSearchError(draft.destination, true); setDestinationError(error); if (error) return; const next = { ...draft, destination: cleanSearchQuery(draft.destination) }; setDraft(next); setFilters(next); }}>
              <label><span>Destination</span><div><MapPin /><input aria-label="Destination" placeholder="Where do you want to go?" value={draft.destination} maxLength={200} onChange={e => { setDraft({...draft,destination:sanitiseLocationInput(e.target.value)}); setDestinationError(undefined); }} aria-invalid={!!destinationError} /></div>{destinationError && <small className="text-xs text-danger" role="alert">{destinationError}</small>}</label>
              <label><span>Travel type</span><div><Luggage /><select value={draft.type} onChange={e => setDraft({...draft,type:e.target.value})}><option value="">Select type</option><option value="package">Holiday packages</option><option value="cruise">Cruises</option><option value="experience">Experiences</option></select></div></label>
              <label><span>Trip duration</span><div><CalendarDays /><select value={draft.duration} onChange={e => setDraft({...draft,duration:e.target.value})}><option value="">Any duration</option><option value="short">Up to 3 days</option><option value="medium">4–7 days</option><option value="long">8+ days</option></select></div></label>
              <label><span>Budget</span><div><Tag /><select value={draft.budget} onChange={e => setDraft({...draft,budget:e.target.value})}><option value="">Any budget</option><option value="10000">Under &#8377;10,000</option><option value="25000">Under &#8377;25,000</option><option value="50000">Under &#8377;50,000</option><option value="100000">Under &#8377;1,00,000</option></select></div></label>
              <button className="offers-submit"><Search size={20} />Find deals</button>
            </form>
          </div>
          <div className="offers-toolbar"><p aria-live="polite">{filtered.length} offers to explore</p><div><label>Sort by <select value={sort} onChange={e => setSort(e.target.value)}><option value="price">Price (lowest first)</option><option value="high">Price (highest first)</option><option value="discount">Biggest discount</option></select></label><div className="offers-view" aria-label="View options"><button aria-pressed={view === "grid"} onClick={() => setView("grid")}><LayoutGrid size={18} />Grid</button><button aria-pressed={view === "list"} onClick={() => setView("list")}><List size={18} />List</button></div></div></div>
          {filtered.length === 0 ? <div className="offers-empty"><Tag size={32} /><h2>{unavailable ? "Offers are taking a little longer to load" : offers.length ? "No offers match your search" : "Your next great deal is on its way"}</h2><p>{unavailable ? "Please refresh the page to try again." : offers.length ? "Try another destination or adjust your filters." : "Check back soon for new holiday offers."}</p>{offers.length > 0 && <button onClick={reset}><RotateCcw size={16} />Clear filters</button>}</div> : sections.map(s => { const items = filtered.filter(o => o.type === s.type); return items.length > 0 && <section className="offers-section" key={s.type}><h2>{s.title}</h2><p>{s.subtitle}</p><div className={`offers-results offers-results-${view}`}>{items.map(o => <OfferCard key={`${o.type}-${o.id}`} pkg={o} />)}</div></section>; })}
        </>}
      </div>}
    </div>
  </div>;
}

