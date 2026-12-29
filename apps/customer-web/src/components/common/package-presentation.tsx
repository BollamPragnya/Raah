import { ItineraryDays } from "./itinerary-days";
import { ArrowRight, CalendarDays, Check, Clock, Compass, MapPin, SlidersHorizontal, Star, Users, X } from "lucide-react";
import Link from "next/link";
import { BookingWidget } from "./booking-widget";
import { Photo, Stars, imageCrossOrigin } from "./media";
import { MobileBookBar } from "./mobile-book-bar";
import { ReviewsSection } from "./reviews";
import { TrackEvent } from "./analytics";
import { TripMedia } from "./trip-media";
import { LinkButton, BackLink } from "@/components/ui/kit";
import { packagePhotos, itineraryPhoto } from "@/lib/package-photos";
import { textOf } from "@/lib/format";
import type { Commerce } from "@/lib/commerce";
import type { PackageDetail } from "@/types/api";
import "./holiday-booking.css";
import { JourneyAlbum } from "./journey-album";
import "./journey.css";

export function PackagePresentation({ p, commerce, serviceChargePercent = 0 }: { p: PackageDetail; commerce: Commerce; serviceChargePercent?: number }) {
  // Older catalogue imports embedded an indicative rate in the itinerary prose.
  const fullDescription = textOf(p.description).replace(/Starting price:\s*(?:USD|INR|\u20b9)\s*[\d,]+(?:\.\d+)?[^.\n]*\.?\s*/gi, "").trim();
  const description = p.summary && fullDescription.startsWith(p.summary)
    ? fullDescription.slice(p.summary.length).trim() : fullDescription;
  const bali = p.destination.slug === "bali" || p.slug.includes("bali");
  const callback = `/callback?interest=${encodeURIComponent(p.title)}&type=package&id=${p.id}&url=${encodeURIComponent(`/packages/${p.slug}`)}`;
  const photos = packagePhotos(p);
  const destinations = ["dubai", "goa", "maldives", "thailand", "switzerland", "singapore", "kerala"];
  const bannerDestination = destinations.find(destination => p.destination.slug === destination || p.slug.includes(destination));
  const banner = p.image?.url || (bali ? "/images/bali-temple-reference-banner.webp" : bannerDestination ? `/images/holiday-banners/${bannerDestination}-hq.webp` : photos[0]?.url);
  const heroShade = bali ? "linear-gradient(90deg, #032c4740 0%, #032c4720 40%, transparent 72%)" : "linear-gradient(90deg, #032c4770 0%, #032c4740 46%, transparent 80%)";
  // A Wikimedia photo is drawn as a real image so it can be fetched without Wikimedia's tracking cookie (a CSS background cannot).
  const heroImg = banner ? imageCrossOrigin(banner) : undefined;
  return <div className="holiday-detail holiday-mosaic-detail hd-curated trip-reader">
    <div className="trip-cover">
      <div className="trip-intro">
        <div className="trip-line">
          <BackLink href="/search?type=package">All holidays</BackLink>
        <Link className="trip-place" href={`/destinations/${p.destination.slug}`}><MapPin size={15} />{p.destination.name}</Link>
        <div className="trip-spec"><Clock size={16}/>{p.durationDays} days &middot; {p.durationNights} nights
          {p.ratingCount > 0 && <Stars avg={p.ratingAvg} count={p.ratingCount} />}
        </div>
        </div>
        <h1>{p.title}</h1>
        {p.summary && <p>{p.summary}</p>}
        <div className="trip-actions">
          <a href="#book">Choose dates <ArrowRight size={17}/></a>
          {p.days.length > 0 && <a href="#itinerary">See itinerary</a>}
        </div>
      </div>
      <JourneyAlbum key={p.id} photos={photos.filter(photo => photo.url !== banner)}>
        <header className="bd-reference-hero" style={{backgroundColor: "#032c47", backgroundImage: heroShade + (banner && !heroImg ? `, url("${banner}")` : "")}}>{banner && heroImg && <><img className="album-image" src={banner} crossOrigin={heroImg} alt="" fetchPriority="high" /><span className="pm-hero-shade" aria-hidden style={{backgroundImage: heroShade}} /></>}</header>
      </JourneyAlbum>
    </div>
    <nav className="reader-nav" aria-label="Package sections"><a href="#overview"><Compass size={14} />Overview</a>{p.days.length > 0 && <a href="#itinerary"><CalendarDays size={14} />Itinerary</a>}{((p.highlights?.length ?? 0) > 0 || !!p.gallery?.length) && <a href="#media"><MapPin size={14} />Gallery</a>}<a href="#inclusions"><Check size={14} />Inclusions</a><a href="#reviews"><Star size={14} />Reviews</a><a href="#book"><Users size={14} />Dates</a></nav>
    <div className="reader-layout"><article><section id="overview" className="hd-section"><div className="trip-notes">
        <a href="#inclusions"><Check size={18}/>{p.inclusions.length} inclusions</a>
        <span><Compass size={18}/>{p.isInternational ? "International" : "Domestic"} holiday</span>
        {p.customisable && <Link href={`/packages/${p.slug}/customise`}><SlidersHorizontal size={18}/>Customise trip</Link>}
      </div>{description && <div className="reader-about"><div><h2>The journey</h2><p>{description}</p></div></div>}</section>
      {p.days.length > 0 && <ItineraryDays>
        {p.days.map((day) => (
          <li key={day.dayNumber}>
            <h3>
              <span className="day-index">Day <b>{String(day.dayNumber).padStart(2,"0")}</b></span>
              <strong>{day.title}</strong>
            </h3>
            <div className="reader-day"><Photo media={itineraryPhoto(photos, `${day.title} ${day.description || ""}`, day.dayNumber - 1) ?? p.image} seed={`${p.slug}-day-${day.dayNumber}`} className="reader-photo" /><div>{day.description && <p>{day.description}</p>}{day.activities?.length ? <ul className="day-stops">{day.activities.map((activity, i) => <li key={i}><MapPin size={14} aria-hidden/>{typeof activity === "string" ? activity : activity.title || "Activity"}</li>)}</ul> : null}</div></div></li>))}</ItineraryDays>}
      <section id="inclusions" className="hd-section reader-coverage"><div className="reader-panel"><h2>What’s included</h2><ul>{p.inclusions.map((item, i) => <li key={i}><Check size={16} />{item}</li>)}</ul></div><div className="reader-panel"><h2>Not included</h2><ul>{p.exclusions.map((item, i) => <li key={i}><X size={16} />{item}</li>)}</ul></div></section>

    </article><aside id="book" className="hd-booking"><div className="reader-reserve"><CalendarDays size={18}/>Dates &amp; travellers</div><BookingWidget productType="PACKAGE" productId={p.id} destinationName={p.destination.name} slug={p.slug} basePricePaise={p.basePricePaise} serviceChargePercent={serviceChargePercent} callbackHref={callback} details={<div className="mt-3 space-y-1"><p className="text-sm">Pay {commerce.advancePercent}% advance to confirm, balance {commerce.balanceDueDaysBeforeTrip} days before travel.</p><p className="text-xs text-muted">Trips starting within {commerce.advanceMinDaysBeforeTrip} days are paid in full when confirmed. Taxes are shown separately on your quote.</p><Link href="/refund-and-cancellation-policy" className="inline-block text-sm font-semibold text-primary-ink underline">Cancellation &amp; Refund Policy</Link></div>} />{p.customisable && <LinkButton variant="secondary" href={`/packages/${p.slug}/customise`} className="w-full"><SlidersHorizontal size={16} />Tailor this itinerary</LinkButton>}<p className="hd-booking-note">You can review your quote before confirming.</p></aside></div>
      <div id="media" className="reader-media"><TripMedia gallery={p.gallery} highlights={p.highlights} /></div><div id="reviews" className="reader-feedback"><ReviewsSection productType="PACKAGE" productId={p.id} /></div>
    <div className="trip-end"><div><h2>Make it your own</h2><p>Talk through dates, stays and route changes with a planner.</p></div><Link href={callback}>Request a call <ArrowRight size={17}/></Link></div>
    <TrackEvent name="view_item" props={{ item_type: "package", item_id: p.id, price_paise: p.basePricePaise }} /><MobileBookBar />
  </div>;
}
