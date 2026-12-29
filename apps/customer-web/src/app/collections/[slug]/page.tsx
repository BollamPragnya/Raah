import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Photo } from "@/components/common/media";
import { TripCard } from "@/components/home/ui";
import { BackLink } from "@/components/ui/kit";
import { publicGet } from "@/lib/public-api";
import type { CollectionCards } from "@/components/common/blocks";
import type { HomeCard } from "@/types/home";

type Collection = Pick<CollectionCards, "slug" | "name" | "description" | "items">;

export async function generateMetadata({ params }: PageProps<"/collections/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const c = await publicGet<Collection>(`collections/${slug}`, 300);
  return { title: c?.name ?? "Collection", description: c?.description ?? undefined };
}

/** A collection our team put together (the home page banners link here). */
export default async function CollectionPage({ params }: PageProps<"/collections/[slug]">) {
  const { slug } = await params;
  const c = await publicGet<Collection>(`collections/${slug}`, 300);
  if (!c) notFound();
  const cover = c.items.find((i) => i.image)?.image ?? null;
  const cards: HomeCard[] = c.items.map((i) => ({
    kind: i.type === "experience" ? "experience" : "package",
    key: `${i.type}:${i.id}`,
    href: i.href,
    title: i.title,
    summary: i.summary ?? undefined,
    image: i.image,
    priceFromPaise: i.basePricePaise ?? undefined,
    rating: i.ratingAvg ?? undefined,
    ratingCount: i.ratingCount,
  }));
  return (
    <div className="space-y-8">
      <BackLink href="/">Back to home</BackLink>
      <header className="relative isolate overflow-hidden rounded-[1.5rem] bg-foreground px-6 py-14 text-white shadow-lift sm:px-12 sm:py-20">
        <Photo media={cover} seed={c.slug} priority className="absolute inset-0 -z-10 size-full" />
        <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-black/75 via-black/40 to-transparent" />
        <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-white/80">Collection · {c.items.length} trips</p>
        <h1 className="mt-2 max-w-2xl text-4xl font-extrabold tracking-tight sm:text-5xl">{c.name}</h1>
        {c.description && <p className="mt-3 max-w-xl text-lg text-white/85">{c.description}</p>}
      </header>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => (
          <TripCard key={card.key} card={card} />
        ))}
      </div>
    </div>
  );
}
