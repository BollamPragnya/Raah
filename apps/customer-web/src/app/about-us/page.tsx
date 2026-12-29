import Link from "next/link";
import { LEGAL } from "@/lib/legal";
import { getServices } from "@/lib/services-server";
import { getTenantSite } from "@/lib/tenant-site";
import { narrowServices, serviceOn } from "@/lib/service-routes";

export const metadata = { title: "Our story" };

export default async function AboutPage() {
  const site = await getTenantSite();
  const holidays = serviceOn(narrowServices(await getServices(),site?.services),"holidays");
  return <article className="story">
    <header id="who">
      <small>About {LEGAL.brand} / Since {LEGAL.foundedYear}</small>
      <h1>Every traveller has a different idea of a good day.</h1>
      <p>Some want the first ferry to Havelock. Others want a slow breakfast and a walk along the shore. At {LEGAL.brand}, we plan holidays around those choices.</p>
      <Link href={holidays ? "/trip-match" : "/callback"}>Start planning &rarr;</Link>
    </header>
    <div className="story-photo" role="img" aria-label="Boats at the Phi Phi Islands"/>
    <section id="what"><h2>What we arrange</h2><p>Our team plans holidays in India and abroad, from family trips and honeymoons to group tours. We can arrange hotels, transfers, sightseeing, treks, flights and cruises on request.</p></section>
    <section id="how"><h2>From idea to departure</h2>
      <ol>
        <li><Link href="/callback">Request a call</Link> and share your dates, travel companions and the places you want to see.</li>
        <li>A consultant works through the itinerary with you and confirms the price before payment.</li>
        <li>Review the <Link href="/pricing">payment terms</Link>, pay the advance through a secure link and settle the balance before travel.</li>
        <li>Find your confirmation, vouchers and itinerary in your inbox and <Link href="/bookings">My reservations</Link>.</li>
      </ol>
    </section>
    <section id="contact"><h2>Meet the people behind your trip</h2>
      <div><p>{LEGAL.brand} is a brand of {LEGAL.legalName}, registered in India (CIN {LEGAL.cin}).</p>
      <p>Registered office: {LEGAL.registeredAddress}</p><p>Our team works from {LEGAL.corporateAddress}.</p>
      <Link href="/contact-us">{LEGAL.phone} &middot; {LEGAL.email}</Link></div>
    </section>
  </article>;
}
