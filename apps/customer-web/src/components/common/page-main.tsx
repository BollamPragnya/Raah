"use client";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, Heart, Headphones } from "lucide-react";
import { serviceOn, type ServiceMap } from "@/lib/service-routes";
import { cx } from "@/components/ui/kit";

/** The home page lays out its own full-width bands; every other page sits in a centred column. */
export function PageMain({ children, services }: { children: ReactNode; services?: ServiceMap }) {
  const pathname = usePathname();
  const home = pathname === "/";
  const section = pathname.split("/")[1];
  const labels: Record<string, string> = {
    "trip-match": "Find my trip", "about-us": "Our story", search: "Explore", packages: "Trip finder", experiences: "Things to do", destinations: "Places",
    events: "Events", offers: "Offers", callback: "Design my trip", bookings: "My reservations",
    support: "Help centre", account: "Profile & settings", "contact-us": "Contact",
  };
  const title = labels[section] ?? section.replaceAll("-", " ");
  return (
    <>
      {!home && (
        <nav aria-label="Travel shortcuts" className="journey-nav">
          <Link href="/">Home</Link>
          <ChevronRight size={14} aria-hidden />
          {section === "packages" && serviceOn(services, "holidays") ? <Link href="/search?type=package">{title}</Link> : <span>{title}</span>}
          <div className="journey-space" />
          {section !== "trip-match" && serviceOn(services, "holidays") && <Link className="journey-match" href="/trip-match">Trip planner</Link>}
          {serviceOn(services, "holidays") && <Link href="/search?type=package&saved=1"><Heart size={15} />Shortlist</Link>}
          <Link href="/contact-us"><Headphones size={15} />Contact</Link>
        </nav>
      )}
      <main id="main" data-page={section} className={cx("flex-1", !home && "container-page py-8 sm:py-10")}>
        {children}
      </main>
    </>
  );
}
