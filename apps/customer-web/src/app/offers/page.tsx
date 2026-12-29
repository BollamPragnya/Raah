import type { Metadata } from "next";
import { OffersExplorer } from "@/components/offers/offers-explorer";
import { getServices } from "@/lib/services-server";
import { getTenantSite } from "@/lib/tenant-site";
import { narrowServices } from "@/lib/service-routes";
import type { OfferItem } from "@/components/offers/deal-card";
import { publicGet } from "@/lib/public-api";
import type { ServiceOfferCard } from "@/types/offers";

export const metadata: Metadata = { title: "Holiday Offers" };

export default async function OffersPage() {
  const [res, cards, services, brand] = await Promise.all([publicGet<{ offers: OfferItem[] }>("offers", 60), publicGet<ServiceOfferCard[]>("offers/cards", 60), getServices(), getTenantSite()]);
  return (
    <>
      <OffersExplorer services={narrowServices(services, brand?.services)} offers={res?.offers ?? []} unavailable={!res} bannerOffers={cards ?? []} />
    </>
  );
}
