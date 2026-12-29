import type { Metadata } from "next";
import { TripMedia } from "@/components/common/trip-media";
import { notFound } from "next/navigation";
import Link from "next/link";
import { BookingWidget } from "@/components/common/booking-widget";
import { TrackEvent } from "@/components/common/analytics";
import { Photo, Stars } from "@/components/common/media";
import { ReviewsSection } from "@/components/common/reviews";
import { MobileBookBar } from "@/components/common/mobile-book-bar";
import { Badge, LinkButton } from "@/components/ui/kit";
import { textOf } from "@/lib/format";
import { publicGet } from "@/lib/public-api";
import { serviceChargePercent } from "@/lib/service-charge";
import type { ExperienceDetail } from "@/types/api";
import { KumaraTrekDetail } from "@/components/experiences/kumara-trek-detail";

export async function generateMetadata({ params }: PageProps<"/experiences/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const e = await publicGet<ExperienceDetail>(`experiences/${slug}`, 300);
  return { title: e?.title ?? "Experience", description: e?.summary ?? undefined };
}

export default async function ExperiencePage({ params }: PageProps<"/experiences/[slug]">) {
  const { slug } = await params;
  const e = await publicGet<ExperienceDetail>(`experiences/${slug}`, 300);
  if (!e) notFound();
  // Named before checkout, not sprung at the payment step.
  const fee = await serviceChargePercent("EXPERIENCE", e.id, e.destination?.id);

  if (/kumara/i.test(e.slug)) {
    return <>
      <TrackEvent name="view_item" props={{ item_type: "experience", item_id: e.id, price_paise: e.basePricePaise }} />
      <KumaraTrekDetail experience={e} booking={<BookingWidget productType="EXPERIENCE" productId={e.id} basePricePaise={e.basePricePaise} serviceChargePercent={fee} />} reviews={<ReviewsSection productType="EXPERIENCE" productId={e.id} />} />
      <MobileBookBar fromPaise={e.basePricePaise} />
    </>;
  }

  return (
    <div className="grid gap-8 pb-16 lg:grid-cols-[1fr_22rem] lg:pb-0">
      <article className="space-y-6">
        <header className="overflow-hidden rounded-3xl border border-border">
          <Photo media={e.image} priority className="h-64 w-full sm:h-96" />
          <div className="space-y-2 p-6">
            <Link href={`/destinations/${e.destination.slug}`} className="text-sm text-primary hover:underline">
              {e.destination.name}
            </Link>
            <h1 className="text-3xl font-bold">{e.title}</h1>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {e.durationHours ? <Badge tone="info">{e.durationHours} hours</Badge> : null}
              <Stars avg={e.ratingAvg} count={e.ratingCount} />
            </div>
            {e.summary && <p className="text-muted">{e.summary}</p>}
          </div>
        </header>
        {textOf(e.description) && <p className="whitespace-pre-line">{textOf(e.description)}</p>}
        <TripMedia gallery={e.gallery} highlights={e.highlights} />
        <ReviewsSection productType="EXPERIENCE" productId={e.id} />
      </article>
      <TrackEvent name="view_item" props={{ item_type: "experience", item_id: e.id, price_paise: e.basePricePaise }} />
      <aside id="book" className="scroll-mt-20 space-y-4 lg:sticky lg:top-24 lg:self-start">
        <BookingWidget productType="EXPERIENCE" productId={e.id} basePricePaise={e.basePricePaise} serviceChargePercent={fee} />
        <LinkButton variant="secondary" href={`/callback?interest=${encodeURIComponent(e.title)}&type=experience&id=${e.id}&url=${encodeURIComponent(`/experiences/${slug}`)}`} className="w-full">
          Talk to a consultant
        </LinkButton>
      </aside>
      <MobileBookBar fromPaise={e.basePricePaise} />
    </div>
  );
}
