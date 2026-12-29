import Link from "next/link";
import Image from "next/image";
import { ArrowRight, ArrowUpRight, Backpack, CalendarDays, Compass, Mountain, Sun, Sunrise, Tent } from "lucide-react";
import { serviceOn, type ServiceMap } from "@/lib/service-routes";
import "./explore-sections.css";

const places = [
  ["india", "Explore India", 3],
  ["international", "Beyond India", 4],
  ["islands", "Island retreats", 2],
] as const;

const activities = [
  ["one-day-trips", "Day escapes", Sun],
  ["sunrise-treks", "Dawn hikes", Sunrise],
  ["two-days-trip", "Weekend adventures", Backpack],
  ["three-day-outing", "Three-day breaks", CalendarDays],
  ["himalayan-treks", "Himalayan trails", Mountain],
  ["domestic-tours", "India tours", Compass],
  ["night-camping", "Camp under the stars", Tent],
] as const;

export function ExploreSections({ services }: { services: ServiceMap }) {
  return <>
    {serviceOn(services, "destinations") && (
      <section className="dis-block home-explore" aria-labelledby="places">
        <div className="dis-label">
          <h2 id="places">Places</h2>
          <Link href="/destinations">All destinations <ArrowRight /></Link>
        </div>
        <div className="place-choices">
          {places.map(([category, label, version]) => (
            <Link key={category} href={`/destinations?category=${category}`}>
              <Image src={`/images/places-${category}-v${version}.webp`} fill sizes="(max-width: 660px) 90vw, 30vw" alt="" unoptimized />
              <span>{label}<ArrowUpRight /></span>
            </Link>
          ))}
        </div>
      </section>
    )}
    {serviceOn(services, "experiences") && (
      <section className="dis-block home-explore" aria-labelledby="things-to-do">
        <div className="dis-label">
          <h2 id="things-to-do">Things to do</h2>
          <Link href="/search?type=experience">All experiences <ArrowRight /></Link>
        </div>
        <div className="activity-choices">
          {activities.map(([tag, label, Icon]) => (
            <Link key={tag} href={`/search?type=experience&tags=${tag}`}><Icon />{label}</Link>
          ))}
          <Link href="/search?type=experience&categories=all"><ArrowUpRight />Every activity</Link>
        </div>
      </section>
    )}
  </>;
}
