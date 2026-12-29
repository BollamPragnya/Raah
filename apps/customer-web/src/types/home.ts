import type { ServiceOfferCard } from "./offers";
import type { Media } from "@/types/api";

/** GET /home: the storefront home page, built from the database (see backend search/application/home.service.ts). */
export interface HomeCard {
  kind: "package" | "experience" | "destination" | "place";
  key: string;
  href: string;
  title: string;
  summary?: string;
  location?: string;
  image: Media | null;
  priceFromPaise?: number;
  durationDays?: number;
  durationNights?: number;
  durationHours?: number;
  rating?: number;
  ratingCount: number;
  route?: string[];
  nextDeparture?: string;
  /** Seats left on the next departure. */
  seatsLeft?: number;
  /** Group size of the next departure. */
  groupSize?: number;
  /** The next few dates with seats (YYYY-MM-DD). */
  dates?: string[];
  departures?: number;
  leader?: boolean;
  tripCount?: number;
}

export interface HomeTab {
  key: string;
  label: string;
  cards: HomeCard[];
}

/** A dated event the admin featured for the home page. */
export interface HomeEvent {
  key: string;
  slug: string;
  href: string;
  title: string;
  tagline: string | null;
  venue: string | null;
  startDate: string;
  endDate: string;
  durationDays: number;
  durationNights: number;
  priceFromPaise: number;
  originalPricePaise: number | null;
  priceNote: string | null;
  seatsNote: string | null;
  image: Media | null;
}

export interface HomeFeed {
  generatedAt: string;
  /** Events the admin chose for the home page; empty hides the section. */
  events?: HomeEvent[];
  /** Offer cards the admin published; empty hides the offers strip entirely. */
  offers?: ServiceOfferCard[];
  stats: {
    destinations: number;
    indiaDestinations: number;
    internationalDestinations: number;
    trips: number;
    experiences: number;
    reviews: { count: number; average: number | null };
    travellersOnTrip: number;
    departuresNext60: number;
    seatsNext60: number;
  };
  heroImages: Array<{ image: Media; label: string; href: string }>;
  board: Array<{ key: string; href: string; destination: string; title: string; date: string; durationDays?: number; durationHours?: number; priceFromPaise?: number; seatsLeft?: number }>;
  /** The hero's orbit: per destination, the trip that leaves next with its next dates and seats. */
  heroStops: Array<{
    key: string;
    place: string;
    placeHref: string;
    image: Media | null;
    trip: { title: string; href: string; durationDays?: number; durationNights?: number; durationHours?: number; priceFromPaise?: number; groupSize?: number; dates: Array<{ date: string; seatsLeft: number }> } | null;
  }>;
  popularSearches: string[];
  trending: HomeCard[];
  onTrip: { mode: "live" | "upcoming"; total: number; items: Array<HomeCard & { count: number }> };
  tripWorthy: HomeTab[];
  groupTours: HomeCard[];
  india: HomeCard[];
  pictures: HomeCard[];
  plans: HomeTab[];
  banners: Array<{ key: string; title: string; description?: string; image: Media | null; href: string; count: number }>;
  moods: HomeTab[];
}

/** GET /home/menu: the header's holidays menu and the footer's page links. */
export interface HomeMenu {
  india: Array<{ slug: string; name: string; fromPaise?: number; tripCount: number }>;
  international: Array<{ slug: string; name: string; fromPaise?: number; tripCount: number }>;
  themes: Array<{ label: string; href: string }>;
  topPicks: HomeCard[];
  experiences: Array<{ title: string; href: string; location: string }>;
  pages: Array<{ slug: string; title: string; href: string }>;
}

export type PromoIcon = "flight" | "hotel" | "holiday" | "cruise" | "bus" | "cab" | "experience";

/** One slide of the home page popup (GET /promos/active). Staff write the words; the layout is fixed. */
export interface PromoSlide {
  id: string;
  badge: string;
  headline: string;
  subline: string | null;
  highlightPrefix: string | null;
  highlightText: string;
  perks: Array<{ icon: PromoIcon; title: string; value: string }>;
  ctaLabel: string;
  /** A path on the site, or an https address. */
  ctaUrl: string;
  photo: Media | null;
}
