import { OfferStrip } from "./offer-strip";
import { publicGet } from "@/lib/public-api";
import type { ServiceOfferCard } from "@/types/offers";

const TITLE: Record<string, string> = {
  flights: "Flight offers",
  hotels: "Hotel offers",
  holidays: "Holiday offers",
  cruises: "Cruise offers",
  bus: "Bus offers",
  cabs: "Cab offers",
  self_drive: "Self-drive offers",
  experiences: "Experience offers",
  events: "Event offers",
};

const SUBTITLE: Record<string, string> = {
  flights: "Instant fare discounts, airline deals, and coupon codes for your next flight.",
  hotels: "Exclusive room deals, luxury resort upgrades, and seasonal savings.",
  holidays: "Curated package markdowns and limited-period holiday getaways.",
  cruises: "Special cabin fares, luxury voyage promotions, and onboard credits.",
  bus: "Intercity route savings, express coach markdowns, and seat promo codes.",
  cabs: "Airport transfer discounts, outstation packages, and city ride offers.",
  self_drive: "Discounted daily rentals, road trip deals, and weekend specials.",
  experiences: "Special access, guided activity discounts, and bucket-list savings.",
  events: "Curated pass discounts, seasonal festivals, and event savings.",
};

/**
 * The offers published for one service, dropped into that service's page. Renders nothing when the admin has
 * published none, so a service with no deals shows no offers heading at all.
 */
export async function ServiceOffers({
  service,
  title,
  subtitle,
}: {
  service: string;
  title?: string;
  subtitle?: string;
}) {
  const offers = await publicGet<ServiceOfferCard[]>(`offers/cards/${service}`, 60);
  if (!offers?.length) return null;
  return (
    <OfferStrip
      offers={offers}
      service={service}
      title={title ?? TITLE[service] ?? "Offers"}
      subtitle={subtitle ?? SUBTITLE[service]}
      seeAll="/offers"
    />
  );
}
