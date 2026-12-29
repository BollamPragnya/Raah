import { ArrowUpRight, BedDouble, Compass, MapPin, Ship, TreePalm } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ComponentType } from "react";
import { Photo, Stars } from "@/components/common/media";
import { Badge, cx } from "@/components/ui/kit";
import { rupees } from "@/lib/format";
import type { CardView, DestinationSummary, SearchHit } from "@/types/api";

const CARD = "flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-card transition duration-300 group-hover:-translate-y-1 group-hover:border-primary/30 group-hover:shadow-lift";

function Price({ paise }: { paise: number }) {
  return (
    <p className="text-right leading-tight">
      <span className="block text-[11px] font-semibold uppercase tracking-wide text-muted">From</span>
      <span className="text-xl font-extrabold text-foreground">{rupees(paise)}</span>
    </p>
  );
}

export function ProductCard({ href, card }: { href: string; card: CardView }) {
  return (
    <Link href={href} aria-label={card.title} className="group block h-full">
      <article className={CARD}>
        <div className="overflow-hidden">
          <Photo media={card.image} seed={card.slug} className="aspect-[4/3] w-full transition-transform duration-500 group-hover:scale-105" />
        </div>
        <div className="flex flex-1 flex-col gap-2 p-5">
          <h3 className="line-clamp-2 text-lg font-bold leading-snug">{card.title}</h3>
          {card.summary && <p className="line-clamp-2 text-sm leading-6 text-muted">{card.summary}</p>}
          <div className="mt-auto flex items-end justify-between gap-3 border-t border-border pt-4">
            <Stars avg={card.ratingAvg} count={card.ratingCount} />
            {href.startsWith("/packages/") ? <span className="text-sm font-bold text-primary">See day plan &rarr;</span> : card.basePricePaise > 0 && <Price paise={card.basePricePaise} />}
          </div>
        </div>
      </article>
    </Link>
  );
}

const HIT_PATH: Record<SearchHit["type"], string> = { package: "packages", experience: "experiences", cruise: "cruises", stay: "hotels", destination: "destinations" };
const HIT_LABEL: Record<SearchHit["type"], string> = { package: "Holiday", experience: "Experience", cruise: "Cruise", stay: "Hotel", destination: "Destination" };
const HIT_ICON: Record<SearchHit["type"], ComponentType<{ className?: string }>> = { package: TreePalm, experience: Compass, cruise: Ship, stay: BedDouble, destination: MapPin };

/** Search hits carry no photo, so the card leads with a landscape banner that names the place. */
export async function HitCard({ hit }: { hit: SearchHit }) {
  if (hit.type === "cruise" || hit.type === "stay") return null;
  const Icon = HIT_ICON[hit.type];
  const showPrice = hit.type === "experience" && hit.priceFromPaise !== undefined;
  return (
    <Link href={`/${HIT_PATH[hit.type]}/${hit.slug}`} aria-label={hit.title} className="group block h-full">
      <article className={CARD}>
        <div className="relative overflow-hidden">
          <Photo media={hit.image} seed={hit.slug} className="h-36 w-full transition-transform duration-500 group-hover:scale-105" />
          <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-white/90 px-3 py-1 text-xs font-bold text-primary-ink shadow-sm backdrop-blur">
            <Icon className="size-3.5" /> {HIT_LABEL[hit.type]}
          </span>
          {(hit.soldOut || hit.lowStock) && (
            <span className="absolute right-3 top-3">
              <Badge tone={hit.soldOut ? "danger" : "warning"}>{hit.soldOut ? "Sold out" : "Few seats left"}</Badge>
            </span>
          )}
        </div>
        <div className="flex flex-1 flex-col gap-2 p-5">
          {hit.destinationName && (
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-accent-ink">
              <MapPin className="size-3.5" aria-hidden /> {hit.destinationName}
            </p>
          )}
          <h3 className="line-clamp-2 text-lg font-bold leading-snug">{hit.title}</h3>
          {hit.summary && <p className="line-clamp-2 text-sm leading-6 text-muted">{hit.summary}</p>}
          <div className="mt-auto flex items-end justify-between gap-3 border-t border-border pt-4">
            <Stars avg={hit.rating} count={hit.ratingCount} />
            {showPrice && <Price paise={hit.priceFromPaise!} />}
          </div>
        </div>
      </article>
    </Link>
  );
}

export function DestinationCard({ d, className, feature }: { d: DestinationSummary; className?: string; feature?: boolean }) {
  return (
    <Link href={`/destinations/${d.slug}`} className={cx("group relative block overflow-hidden rounded-2xl bg-surface-2 shadow-card transition duration-300 hover:shadow-lift", className)}>
      <Photo media={d.image} seed={d.slug} className={cx("w-full transition-transform duration-700 group-hover:scale-105", feature ? "aspect-[16/10] h-full sm:aspect-[16/9] lg:aspect-auto lg:min-h-[22rem]" : "aspect-[4/5] lg:aspect-[4/3]")} />
      <div className="absolute inset-0 bg-gradient-to-t from-[#06202f]/80 via-[#06202f]/10 to-transparent" aria-hidden />
      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-4 text-white sm:p-5">
        <div>
          <p className={cx("font-extrabold leading-tight", feature ? "text-2xl sm:text-3xl" : "text-lg")}>{d.name}</p>
          <p className="mt-0.5 text-xs font-medium text-white/85">{d.region ? `${d.region}, ${d.country}` : d.country}</p>
        </div>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/90 text-primary-ink transition group-hover:bg-white group-hover:text-accent" aria-hidden>
          <ArrowUpRight className="size-5" />
        </span>
      </div>
    </Link>
  );
}
