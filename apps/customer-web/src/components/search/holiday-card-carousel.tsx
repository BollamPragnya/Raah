"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Photo } from "@/components/common/media";
import type { Media, PackageDetail } from "@/types/api";
import galleryData from "@/lib/holiday-photos.json";
import creditData from "@/lib/destination-photo-credits.json";

type LicensedPhoto = Media & { caption: string; author: string; license: string; licenseUrl: string; source: string; changes: string };
const galleries = galleryData as Record<string, LicensedPhoto[]>;
const credits = creditData as Array<{ spot: string; destination: string; title: string; author: string; license: string; licenseUrl: string; source: string }>;

export function holidayCardPhotos(detail: PackageDetail | null, slug: string): Media[] {
  const destination = detail?.destination.slug ?? "";
  const sourced = galleries[destination] ?? Object.entries(galleries).find(([key]) => slug.includes(key))?.[1] ?? [];
  const catalogue = (detail?.gallery ?? []).filter(p => p.kind === "image");
  return [detail?.image, ...catalogue, ...sourced].filter((photo): photo is Media => !!photo?.url).filter((p, i, list) => list.findIndex(other => other.url === p.url) === i);
}

export function HolidayCardCarousel({ detail, title, slug, start = 0 }: { start?: number; detail: PackageDetail | null; title: string; slug: string }) {
  const [index, setIndex] = useState<number | null>(null);
  // Database media is the package's approved identity; curated destination photos remain a fallback and carousel supplement.
  const photos = holidayCardPhotos(detail, slug);
  const current = (index ?? start) % Math.max(1, photos.length);

  return <>
    <div className="hx-slides">
      <Photo key={photos[current]?.url} media={photos[current]} seed={slug} className="h-full w-full object-cover" />
    </div>
    {photos.length > 1 && <div className="hx-photo-controls" role="group" aria-label={`Photos of ${title}`}> 
      <button type="button" aria-label="Previous photo" onClick={() => setIndex((current + photos.length - 1) % photos.length)}><ChevronLeft size={18} /></button>
      <button type="button" aria-label="Next photo" onClick={() => setIndex((current + 1) % photos.length)}><ChevronRight size={18} /></button>
    </div>}
  </>;
}

export function HolidayPhotoCredits() {
  return <details className="hx-photo-credits"><summary>Itinerary photo credits</summary><p>Destination photography from Wikimedia Commons and AI-generated Bali destination illustrations prepared from your reference. Images are resized and cropped for display.</p><ul>{Object.values(galleries).flat().map(p => <li key={p.url}>{p.source ? <a href={p.source} target="_blank" rel="noreferrer">{p.caption}</a> : p.caption} — {p.author} · {p.licenseUrl ? <a href={p.licenseUrl} target="_blank" rel="noreferrer">{p.license}</a> : p.license}</li>)}{credits.map(c => <li key={c.source}><a href={c.source} target="_blank" rel="noreferrer">{c.spot}, {c.destination}</a> — {c.author} · {c.licenseUrl ? <a href={c.licenseUrl} target="_blank" rel="noreferrer">{c.license}</a> : c.license}</li>)}</ul></details>;
}
