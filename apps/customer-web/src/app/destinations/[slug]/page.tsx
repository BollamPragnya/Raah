import { TripMedia } from "@/components/common/trip-media";
import { ArrowLeft, MapPin } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DestinationPhoto } from "@/components/destinations/destination-photo";
import { ProductCard } from "@/components/search/cards";
import { SectionHeading, BackLink } from "@/components/ui/kit";
import { textOf } from "@/lib/format";
import { publicGet } from "@/lib/public-api";
import { withDevIndiaDestinationImage } from "@/lib/dev-india-destination-images";
import type { DestinationDetail, PackageDetail } from "@/types/api";
import { destinationFallbackVisual, destinationFocalPoint, destinationHeroVisual, destinationRegion, destinationRegions, type DestinationRegion } from "@/lib/destination-visuals";
import { withDevIndiaPackageImage } from "@/lib/dev-india-package-images";
import "./destination-detail.css";

export async function generateMetadata({ params }: PageProps<"/destinations/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const d = await publicGet<DestinationDetail>(`destinations/${slug}`, 300);
  return { title: d?.name ?? "Destination", description: d?.summary ?? undefined };
}

export default async function DestinationPage({ params, searchParams }: PageProps<"/destinations/[slug]">) {
  const { slug } = await params;
  const destination = await publicGet<DestinationDetail>(`destinations/${slug}`, 300);
  if (!destination) notFound();
  const d = withDevIndiaDestinationImage(destination);
  if (process.env.NODE_ENV === "development" && ["india", "in", "ind"].includes(d.country.trim().toLowerCase())) {
    d.packages = await Promise.all(d.packages.map(async (card) => {
      if (card.image) return card;
      const detail = await publicGet<PackageDetail>(`packages/${encodeURIComponent(card.slug)}`, 120);
      const image = detail ? withDevIndiaPackageImage(detail).image : null;
      return image ? { ...card, image } : card;
    }));
  }
  const query = await searchParams;
  const region: DestinationRegion = query.region === "india" || query.region === "international" || query.region === "islands" ? query.region : destinationRegion(d);

  return (
    <div className="space-y-12">
      <header>
        <div className="mb-4"><BackLink href={`/destinations?category=${region}`}>Back to {destinationRegions[region].title}</BackLink></div>
        <div className="destination-detail-hero relative overflow-hidden rounded-[2rem] shadow-card">
          <DestinationPhoto media={destinationHeroVisual(d)} fallback={destinationFallbackVisual(d)} priority focalPoint={destinationFocalPoint(d.slug)} className="destination-detail-hero-image" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#06202f]/80 via-[#06202f]/15 to-transparent" aria-hidden />
          <div className="absolute inset-x-0 bottom-0 p-6 text-white sm:p-10">
            <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-white/90">
              <MapPin className="size-4" aria-hidden /> {d.region ? `${d.region}, ${d.country}` : d.country}
            </p>
            <h1 className="mt-1 text-4xl font-extrabold tracking-tight sm:text-5xl">{d.name}</h1>
          </div>
        </div>
        {textOf(d.description) && <p className="mt-6 max-w-3xl whitespace-pre-line text-lg leading-8 text-foreground/80">{textOf(d.description)}</p>}
      </header>
      <TripMedia gallery={d.gallery} highlights={d.highlights} />

      {d.packages.length > 0 && (
        <section>
          <SectionHeading title="Routes to explore" subtitle={`Compare itineraries for ${d.name}.`} />
          <div className="route-directory grid gap-6 lg:grid-cols-2">
            {d.packages.map((p) => (
              <ProductCard key={p.id} href={`/packages/${p.slug}`} card={p} />
            ))}
          </div>
        </section>
      )}
      {d.experiences.length > 0 && (
        <section>
          <SectionHeading title="Local activities" subtitle="Things to do once you are there." />
          <div className="route-directory grid gap-6 lg:grid-cols-2">
            {d.experiences.map((p) => (
              <ProductCard key={p.id} href={`/experiences/${p.slug}`} card={p} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
