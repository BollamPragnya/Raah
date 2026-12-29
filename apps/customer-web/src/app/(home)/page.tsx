import { ExploreSections } from "@/components/home/explore-sections";
import { HomeFallback } from "@/components/home/sections";
import { Discover } from "@/components/home/discover";
import { HomeSearch } from "@/components/common/home-search";
import { PromoPopup } from "@/components/promo/promo-popup";
import { OfferStrip } from "@/components/offers/offer-strip";
import { ServiceHome } from "@/components/home/service-home";
import { siteFor } from "@/lib/brand";
import { serviceOn, narrowServices } from "@/lib/service-routes";
import { getServices } from "@/lib/services-server";
import { getTenantSite } from "@/lib/tenant-site";
import { publicGet } from "@/lib/public-api";
import type { DestinationSummary } from "@/types/api";
import type { HomeFeed, PromoSlide } from "@/types/home";
import type { FinderOptions } from "@/components/home/trip-finder";


export default async function Home() {
  const [feed, destinations, finder, promos] = await Promise.all([publicGet<HomeFeed>("home", 60), publicGet<DestinationSummary[]>("destinations", 300), publicGet<FinderOptions>("home/finder", 60), publicGet<{ slides: PromoSlide[] }>("promos/active", 60)]);
  const slides = promos?.slides ?? [];
  // What this site offers: the admin's switches, narrowed to a partner's plan. A section for a service that is off is left out.
  const brand = await getTenantSite();
  const services = narrowServices(await getServices(), brand?.services);
  const on = (key: string) => serviceOn(services, key);
  const places = (destinations ?? []).map((d) => ({ name: d.name, slug: d.slug }));

  // No holiday packages in the plan: the regular home page is built from them, so this site gets a home put together from the services it does have.
  if (!on("holidays")) {
    const site = siteFor(brand);
    return (
      <div className="home-screen bg-white">
        <ServiceHome name={site.name} services={services} phoneHref={site.phoneHref} />
        {on("offers") && (feed?.offers?.length ?? 0) > 0 && <OfferStrip offers={feed!.offers ?? []} title="Offers for you" subtitle="Live deals right now." seeAll="/offers" />}
        <PromoPopup slides={slides} />
      </div>
    );
  }

  if (!feed) {
    return (
      <div className="home-screen bg-white">
        <section className="bg-primary-soft py-12">
          <div className="container-page">
            <h1 className="mb-7 font-display text-4xl font-bold tracking-tight sm:text-6xl">Where would you like to go?</h1>
            <HomeSearch destinations={places} />
          </div>
        </section>
        <div className="container-page"><ExploreSections services={services} /></div>
        <HomeFallback />
        <PromoPopup slides={slides} />
      </div>
    );
  }

  return (
    <div className="home-screen bg-white">
      <Discover feed={feed} finder={finder} services={services} promotions={slides} />
    </div>
  );
}



