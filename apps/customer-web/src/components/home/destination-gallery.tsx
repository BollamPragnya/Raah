"use client";

import { useState } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { ScenicPlaceholder } from "@/components/common/media";
import type { HomeFeed } from "@/types/home";

const photos: Record<string, string> = {
  "Himachal Pradesh": "/images/india-himachal.webp",
  Switzerland: "/images/holidays/switzerland-1.webp",
  Thailand: "/images/holidays/thailand-1.webp",
  Goa: "/images/india-goa.webp",
  Sikkim: "/images/india-sikkim.webp",
  Bali: "/images/holidays/bali-2.webp",
  Maldives: "/images/holidays/maldives-2.webp",
};

export function DestinationGallery({ stops }: { stops: HomeFeed["heroStops"] }) {
  const [index, setIndex] = useState(0);
  const current = index % (stops.length || 1);
  const stop = stops[current];
  const media = stop?.image;
  const photo = stop ? photos[stop.place] ?? (media?.loops?.length ? media.variants.at(-1)?.webp : media?.url) : photos.Maldives;

  return (
    <section className="cover-story" aria-label="Featured destinations">
      <div className="absolute inset-0 -z-10">
        <ScenicPlaceholder seed={stop?.key} className="size-full" />
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element -- catalogue photos include external poster URLs
          <img key={photo} src={photo} alt="" fetchPriority="high" className="absolute inset-0 size-full object-cover"
            onError={(event) => { event.currentTarget.hidden = true; }} />
        )}
      </div>
      <div className="container-page cover-inner">
        <div aria-live="polite">
          <p className="cover-kicker">Destination spotlight</p>
          <h1>{stop?.place ?? "Find your escape"}</h1>
          <Link href={stop?.trip?.href ?? stop?.placeHref ?? "/search?type=package"} className="cover-link">
            {stop?.trip?.title ?? "Explore holidays"} <ArrowUpRight aria-hidden size={22} />
          </Link>
        </div>
        {stops.length > 1 && (
          <div className="cover-controls">
            <span>{String(current + 1).padStart(2, "0")} / {String(stops.length).padStart(2, "0")}</span>
            {[-1, 1].map((step) => (
              <button key={step} type="button" aria-label={step < 0 ? "Previous destination" : "Next destination"}
                onClick={() => setIndex((current + step + stops.length) % stops.length)}>
                {step < 0 ? <ArrowLeft /> : <ArrowRight />}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
