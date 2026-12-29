import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Globe2, Landmark, Palmtree } from "lucide-react";
import { publicGet } from "@/lib/public-api";
import type { DestinationSummary } from "@/types/api";
import { DestinationRegionExplorer } from "@/components/destinations/india-explorer";
import { withDevIndiaDestinationImage } from "@/lib/dev-india-destination-images";
import "@/components/destinations/destinations-dashboard.css";

export const metadata: Metadata = { title: "Travel atlas" };

const categories = [
  { id: "india", title: "Explore India", subtitle: "Temples, beaches, mountains, heritage and more", image: "destinations-india", icon: Landmark },
  { id: "international", title: "Beyond India", subtitle: "Iconic cities, global experiences and more", image: "destinations-international", icon: Globe2 },
  { id: "islands", title: "Island retreats", subtitle: "Tropical getaways, crystal clear waters and more", image: "destinations-islands", icon: Palmtree },
] as const;

function isIndia(destination: DestinationSummary) {
  return ["india", "in", "ind"].includes(destination.country.trim().toLowerCase());
}

function isIsland(destination: DestinationSummary) {
  const text = `${destination.name} ${destination.slug} ${destination.country} ${destination.region ?? ""}`.toLowerCase();
  return /\b(islands?|maldives|bali|mauritius|seychelles|andaman|nicobar|lakshadweep|sri lanka|sri-lanka|phuket|koh samui|fiji|bora bora|bora-bora|hawaii|santorini|zanzibar)\b/.test(text);
}

export default async function Destinations({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  // `group` is the older name for `category`; keep it working for existing links.
  const wanted = typeof params.category === "string" ? params.category : typeof params.group === "string" ? params.group : "";
  const category = categories.find((item) => item.id === wanted);
  const list = await publicGet<DestinationSummary[]>("destinations", 300);
  const filtered = (list ?? []).map(withDevIndiaDestinationImage).filter((destination) => category?.id === "india" ? isIndia(destination) : category?.id === "international" ? !isIndia(destination) : category?.id === "islands" ? isIsland(destination) : true);
  if (category) return <DestinationRegionExplorer key={category.id} region={category.id} destinations={filtered} unavailable={!list} initialQuery={typeof params.q === "string" ? params.q : ""} initialSort={typeof params.sort === "string" ? params.sort : "recommended"} />;
  return (
    <div className="destinations-dashboard">
      <header className="ds-hero"><div className="ds-shell ds-intro"><p className="ds-eyebrow">Travel atlas</p><h1>Where to next?</h1><p className="ds-subtitle">Pick a place and see every holiday, experience and hotel we offer there.</p></div></header>
      <div className="ds-shell ds-body">
        <nav className="ds-category-grid" aria-label="Explore destinations by region">
          {categories.map(({ id, title, subtitle, image, icon: Icon }) => <Link key={id} href={`/destinations?category=${id}`} className={`ds-category ds-category-${id}`} style={{ backgroundImage: `url('/images/${image}.webp')` }}>
            <div className="ds-category-shade" /><div className="ds-category-content"><Icon className="ds-category-icon" strokeWidth={1.4} aria-hidden /><h2>{title}</h2><p>{subtitle}</p><span className="ds-explore">Browse places<ArrowRight size={16} aria-hidden /></span></div><span className="ds-category-arrow" aria-hidden><ArrowRight /></span>
          </Link>)}
        </nav>
        {!list && <p className="ds-notice" role="status">Live destinations are temporarily unavailable. Please try again shortly.</p>}
        <details className="ds-image-note"><summary>About these images</summary><p>Category images and the panoramic banner are AI-generated travel illustrations. Explore a region to view destinations currently available in our catalogue.</p></details>
        </div>
    </div>
  );
}
