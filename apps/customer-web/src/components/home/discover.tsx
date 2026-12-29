"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, ArrowUpRight, ArrowLeft, MapPin, Star, Users } from "lucide-react";
import { ScenicPlaceholder } from "@/components/common/media";
import { OfferStrip } from "@/components/offers/offer-strip";
import { rupees } from "@/lib/format";
import { serviceOn, type ServiceMap } from "@/lib/service-routes";
import type { HomeCard, HomeFeed, PromoSlide } from "@/types/home";
import { ExploreSections } from "./explore-sections";
import { TripFinder, type FinderOptions } from "./trip-finder";
import { nightsLabel, shortDate } from "./ui";
import "./discover.css";

const photos: Record<string, string> = {
  "Himachal Pradesh": "india-himachal", Manali: "india-himachal", Sikkim: "india-sikkim",
  Rajasthan: "india-rajasthan", Ladakh: "india-ladakh", Kashmir: "india-kashmir",
  Kerala: "guides/alleppey", Singapore: "holidays/singapore-1", Goa: "india-goa",
  Maldives: "holidays/maldives-2", Dubai: "holidays/dubai-2", Bali: "holidays/bali-2",
  Thailand: "guides/phi-phi", Switzerland: "holidays/switzerland-1",
};

function Picture({ card, localPhoto, priority }: { priority?: boolean; localPhoto?: string; card: Pick<HomeCard, "image" | "location" | "title"> }) {
  const { image, title, location } = card;
  const local = localPhoto ?? photos[title] ?? photos[location ?? ""];
  const fallback = local ? "/images/" + local + ".webp" : undefined;
  const src = localPhoto ? fallback : image?.loops?.length ? fallback ?? image.variants.at(-1)?.webp : image?.url ?? fallback;
  return (
    <span className="trip-photo">
      <ScenicPlaceholder seed={title} className="size-full" />
      {/* eslint-disable-next-line @next/next/no-img-element -- media may be hosted on the catalogue CDN */}
      {src && <img src={src} alt="" loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : "auto"} key={src} onError={(e) => {
        const img = e.currentTarget;
        if (fallback && img.getAttribute("src") !== fallback) img.src = fallback;
        else img.hidden = true;
      }} />}
    </span>
  );
}

function TripBrowser({ feed }: { feed: HomeFeed }) {
  const choices = [
    { key: "popular", label: "Top picks", cards: feed.trending },
    ...feed.moods, ...feed.plans,
    { key: "groups", label: "Travel together", cards: feed.groupTours },
  ].filter((tab) => tab.cards.length);
  const [filter, setFilter] = useState("popular");
  const [expanded, setExpanded] = useState(false);
  const selected = choices.find((tab) => tab.key === filter) ?? choices[0];
  if (!selected) return null;
  const places = new Set<string>();
  const rest: HomeCard[] = [];
  const first = selected.cards.filter(card => {
    const place = card.location || card.key;
    if (places.has(place)) { rest.push(card); return false; }
    places.add(place);
    return true;
  });
  const cards = [...first, ...rest];
  return (
    <section className="dis-block" id="discover-trips">
      <div className="dis-label"><h2>Handpicked trips</h2><Link href="/search?type=package">Browse itineraries <ArrowRight /></Link></div>
      <div className="dis-filters" aria-label="Filter trips">
        {choices.map((tab) => <button key={tab.key} aria-pressed={tab === selected} onClick={() => { setFilter(tab.key); setExpanded(false); }}>{tab.label}</button>)}
      </div>
      <div className="dis-cards">
        {cards.slice(0, expanded ? cards.length : 4).map((card) => (
          <Link key={card.key} href={card.href} className="dis-trip">
            <Picture card={card} />
            <div className="dis-info">
              <small>{card.location || selected.label} {nightsLabel(card) && " / " + nightsLabel(card)}</small>
              <h3>{card.title}</h3>
              <div className="dis-price">
                <strong>See the route</strong>
                {card.rating ? <span><Star size={14} fill="currentColor" /> {card.rating}</span> : <ArrowUpRight size={20} />}
              </div>
            </div>
          </Link>
        ))}
      </div>
      {cards.length > 4 && <button className="dis-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "Collapse trips" : "See all " + cards.length + " trips"}</button>}
    </section>
  );
}

const guidePhotos: Record<string, string> = {
  "Marina Bay Sands": "guides/marina-bay-sands",
  "Gardens by the Bay": "guides/gardens-by-the-bay",
  "Gardens by the Bay Evening": "holidays/singapore-2",
  "Island resorts": "guides/maldives-villa",
  "White-sand beaches": "guides/maldives-beach",
  "Ko Phi Phi": "guides/phi-phi",
  "Krabi islands": "guides/krabi",
  "The Matterhorn, Zermatt": "guides/matterhorn",
  "Eiger and M?nch": "guides/grindelwald",
  "Eiger and M\u00f6nch": "guides/grindelwald",
  "Hoi An old town": "guides/hoi-an",
  "Assembly halls of Hoi An": "guides/hoi-an-temple",
};

function Atlas({ feed }: { feed: HomeFeed }) {
  const tabs = feed.tripWorthy.filter((tab) => tab.cards.length);
  const [index, setIndex] = useState(0);
  const tab = tabs[index] ?? tabs[0];
  if (!tab) return null;
  return (
    <section className="dis-atlas">
      <h2>Local favourites</h2>
      <div className="dis-countries" role="group" aria-label="Choose a country">
        {tabs.map((t, i) => <button key={t.key} aria-pressed={tab === t} onClick={() => setIndex(i)}>{t.label}</button>)}
      </div>
      <div className="dis-stops" aria-live="polite">
        {tab.cards.map(card => <Link href={card.href} key={card.key}>
          <Picture card={card} localPhoto={guidePhotos[card.title]} />
          <strong>{card.title.replace("M?nch", "M\u00f6nch")}<ArrowUpRight size={18} aria-hidden /></strong>
        </Link>)}
      </div>
    </section>
  );
}


export function Discover({ feed, finder, services, promotions = [] }: { promotions?: PromoSlide[];  feed: HomeFeed; finder: FinderOptions | null; services: ServiceMap }) {
  const on = (key: string) => serviceOn(services, key);
  const events = on("events") ? feed.events ?? [] : [];
  const [spot, setSpot] = useState(0);
  const feature = feed.heroStops[spot];
  return (
    <div className="discover">
      <section className="cover" aria-label="Featured journeys">
        <Picture priority card={{title:feature?.place ?? "Kerala",image:feature?.image ?? null}} localPhoto={photos[feature?.place ?? "Kerala"]} />
        <div className="cover-copy">
          <small>Travel thoughtfully ? Travel Raah</small>
          <h1>Find your <em>somewhere.</em></h1>
          <div className="journal-search"><TripFinder options={finder}/></div>
        </div>
        {feature && <div className="cover-controls">
          <Link aria-live="polite" href={feature.trip?.href ?? feature.placeHref}><MapPin size={16}/>{feature.place}<ArrowUpRight size={16}/></Link>
          {feed.heroStops.length > 1 && <>
            <button aria-label="Previous journey" onClick={()=>setSpot((spot+feed.heroStops.length-1)%feed.heroStops.length)}><ArrowLeft size={18}/></button>
            <span>{String(spot+1).padStart(2,"0")} / {String(feed.heroStops.length).padStart(2,"0")}</span>
            <button aria-label="Next journey" onClick={()=>setSpot((spot+1)%feed.heroStops.length)}><ArrowRight size={18}/></button>
          </>}
        </div>}
      </section>

      <div className="dis-wrap">
        <nav className="planning-links" aria-label="Start planning">
          <Link href="/search?type=package">All holidays <ArrowUpRight /></Link>
          <Link href="/trip-match">Find my trip <ArrowUpRight /></Link>
          <Link href="/search?type=package&saved=1">My shortlist <ArrowUpRight /></Link>
        </nav>
        <TripBrowser feed={feed} />
        <ExploreSections services={services} />
        {on("destinations") && !!feed.india.length && <section className="dis-block">
          <div className="dis-label"><h2>Explore India</h2><Link href="/destinations?category=india">All of India <ArrowRight /></Link></div>
          <div className="dis-india">{feed.india.slice(0, 6).map(card => (
            <Link key={card.key} href={card.href}>
              <Picture card={card} />
              <strong>{card.title}</strong>
              <span>{card.location}</span>
            </Link>
          ))}</div>
        </section>}
        {!!promotions.length && <section className="journal-promos" aria-label="Seasonal offers">
          {promotions.map(item => <Link href={item.ctaUrl} key={item.id}>
            <Picture card={{title:item.headline, image:item.photo}} />
            <div><small>{item.badge}</small><h3>{item.headline}</h3>{item.subline}</div>
            <ArrowUpRight />
          </Link>)}
        </section>}
        {on("offers") && !!feed.offers?.length && <OfferStrip offers={feed.offers} homeGrid seeAll="/offers" />}
        {!!events.length && <section className="dis-block"><div className="dis-label"><h2>Festival calendar</h2><Link href="/events">See the line-up <ArrowRight /></Link></div>
          {events.slice(0, 3).map((event) => <Link className="dis-event" key={event.key} href={event.href}><b>{shortDate(event.startDate)}</b><strong>{event.title}</strong><span>{event.venue}</span><b>{rupees(event.priceFromPaise)}</b><ArrowRight /></Link>)}
        </section>}
        <Atlas feed={feed} />
        <section className="dis-help"><Users size={35} /><h2>Want a personalised itinerary?</h2><Link href="/callback">Speak to a planner <ArrowRight /></Link></section>
      </div>
    </div>
  );
}
