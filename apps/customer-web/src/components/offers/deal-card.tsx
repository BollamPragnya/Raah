"use client";
import { useState } from "react";
import { ArrowRight, CalendarDays, MapPin } from "lucide-react";
import Link from "next/link";
import { imageCrossOrigin } from "@/components/common/media";
import { rupees } from "@/lib/format";
import type { Media } from "@/types/api";
export interface OfferItem {
  type: "package" | "cruise" | "experience";
  id: string; slug: string; href: string; title: string; summary: string | null;
  destination: string; duration: string | null; endsAt: string | null;
  ratingAvg: number | null; ratingCount: number; originalPaise: number;
  pricePaise: number; discountPercent: number; image: Media | null;
}
const LABEL = { package: "Holiday", cruise: "Cruise", experience: "Experience" };
export function OfferCard({ pkg }: { pkg: OfferItem }) {
  const [failed, setFailed] = useState(false);
  const destination = `${pkg.destination} ${pkg.title}`.toLowerCase();
  const place = ["goa", "kerala", "dubai", "bali", "maldives", "thailand", "singapore", "switzerland"].find(p => destination.includes(p));
  const fallback = place ? `/images/holiday-banners/${place}.webp` : "/images/holiday-tropical-banner.webp";
  const source = pkg.image?.variants[0]?.webp ?? (pkg.image?.loops?.length ? undefined : pkg.image?.url);
  return <Link href={pkg.href} className="offer-card">
    <div className="offer-card-image">
      {/* eslint-disable-next-line @next/next/no-img-element -- remote catalogue photos with a local fallback */}
      <img src={!failed && source ? source : fallback} crossOrigin={!failed ? imageCrossOrigin(source) : undefined} alt={!failed && source ? pkg.image?.alt ?? pkg.title : `${pkg.destination} travel inspiration`} onError={() => setFailed(true)} className="offer-card-photo" loading="lazy" />
      {(failed || !source) && <span className="offer-card-inspiration">Destination inspiration</span>}
      <span className="offer-card-discount">{pkg.discountPercent}% OFF</span><span className="offer-card-type">{LABEL[pkg.type]}</span>
    </div>
    <div className="offer-card-content"><div><h3>{pkg.title}</h3><p className="offer-card-location"><MapPin size={12} />{pkg.destination}</p>{pkg.duration && <p className="offer-card-duration"><CalendarDays size={13} />{pkg.duration}</p>}</div>
      {pkg.type !== "package" && <div className="offer-card-price"><small>Starting from</small><strong>{rupees(pkg.pricePaise)}</strong><del>{rupees(pkg.originalPaise)}</del></div>}
      <div className="offer-card-bottom"><span>{pkg.type === "package" ? "Holiday itinerary" : "You save " + rupees(pkg.originalPaise - pkg.pricePaise)}{pkg.endsAt && ` · Ends ${new Date(pkg.endsAt).toLocaleDateString("en-IN",{day:"numeric",month:"short",timeZone:"Asia/Kolkata"})}`}</span><span>View offer <ArrowRight size={14} /></span></div>
    </div>
  </Link>;
}
