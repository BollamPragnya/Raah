/** Shapes returned by the Raah API (the parts the storefront uses). */
export interface Media {
  id: string;
  url: string;
  alt: string | null;
  width: number | null;
  height: number | null;
  variants: Array<{ width: number; webp: string; avif: string }>;
  /** Short silent loops of a video (largest first); when present the media shows as a looping video with its poster. */
  loops?: Array<{ height: number; url: string }>;
}

/** A photo or video from the gallery. */
export interface GalleryItem extends Media {
  kind: "image" | "video";
  embed: boolean;
  mime: string;
  caption: string | null;
}

/** A place a trip covers. */
export interface Highlight {
  name: string;
  description: string | null;
  image: Media | null;
}

export interface CardView {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  basePricePaise: number;
  currency: string;
  ratingAvg: number | null;
  ratingCount: number;
  image: Media | null;
}

export interface DestinationSummary {
  id: string;
  slug: string;
  name: string;
  country: string;
  region: string | null;
  summary: string | null;
  image: Media | null;
}

export interface DestinationDetail extends DestinationSummary {
  gallery?: GalleryItem[];
  highlights?: Highlight[];
  description: string | null;
  packages: CardView[];
  experiences: CardView[];
  cruises: CardView[];
  stays: Array<{ id: string; slug: string; name: string; type: string; starRating: number | null; ratingAvg: number | null; ratingCount: number; image: Media | null }>;
}

export interface Batch {
  id: string;
  label: string | null;
  startDate: string;
  endDate?: string | null;
  pickupPoints: Array<{ id: string; name: string; address?: string | null; pickupTime: string | null }>;
}

export interface PackageDetail {
  gallery?: GalleryItem[];
  highlights?: Highlight[];
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  description: unknown;
  durationDays: number;
  durationNights: number;
  basePricePaise: number;
  currency: string;
  isInternational: boolean;
  tags: string[];
  inclusions: string[];
  exclusions: string[];
  ratingAvg: number | null;
  ratingCount: number;
  customisable: boolean;
  destination: { id: string; slug: string; name: string };
  image: Media | null;
  days: Array<{ dayNumber: number; title: string; description: string | null; activities: Array<string | { title?: string }> | null }>;
  batches: Batch[];
}

export interface CruiseDetail {
  gallery?: GalleryItem[];
  highlights?: Highlight[];
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  description: unknown;
  cruiseLine: string | null;
  shipName: string | null;
  embarkPort: string | null;
  disembarkPort: string | null;
  durationDays: number;
  durationNights: number;
  basePricePaise: number;
  currency: string;
  isInternational: boolean;
  tags: string[];
  inclusions: string[];
  exclusions: string[];
  ratingAvg: number | null;
  ratingCount: number;
  destination: { id: string; slug: string; name: string };
  image: Media | null;
  stops: Array<{ dayNumber: number; port: string; isSeaDay: boolean; arrival: string | null; departure: string | null; description: string | null }>;
  cabins: Array<{ id: string; name: string; description: string | null; maxOccupancy: number; pricePaise: number; amenities: string[] }>;
}

/** A dated trip built around a festival, concert, race or show. */
export interface EventSummary {
  id: string;
  slug: string;
  title: string;
  tagline: string | null;
  summary: string | null;
  venue: string | null;
  startDate: string;
  endDate: string;
  durationDays: number;
  durationNights: number;
  basePricePaise: number;
  originalPricePaise: number | null;
  currency: string;
  priceNote: string | null;
  isInternational: boolean;
  seatsNote: string | null;
  tags: string[];
  destination: { slug: string; name: string };
  image: Media | null;
  /** Places left, or null when the event sells without a limit. */
  seatsLeft: number | null;
  soldOut: boolean;
  salesOpenAt: string | null;
  salesCloseAt: string | null;
  /** False means the Book button must not be offered. */
  bookable: boolean;
  reason: "SOLD_OUT" | "NOT_OPEN" | "CLOSED" | null;
}

export interface EventDetail extends Omit<EventSummary, "destination"> {
  description: unknown;
  /** Null means that room is not sold, so the page does not offer it. */
  singleSupplementPaise: number | null;
  tripleSharingPaise: number | null;
  childPricePaise: number | null;
  inclusions: string[];
  exclusions: string[];
  destination: { id: string; slug: string; name: string };
  gallery?: GalleryItem[];
  highlights?: Highlight[];
  days: Array<{ dayNumber: number; title: string; description: string | null }>;
}

export interface ExperienceDetail {
  gallery?: GalleryItem[];
  highlights?: Highlight[];
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  description: unknown;
  durationHours: number | null;
  basePricePaise: number;
  currency: string;
  tags: string[];
  ratingAvg: number | null;
  ratingCount: number;
  destination: { id: string; slug: string; name: string };
  image: Media | null;
  batches: Batch[];
}

export interface SearchHit {
  id: string;
  type: "package" | "experience" | "cruise" | "stay" | "destination";
  slug: string;
  title: string;
  summary?: string;
  tags?: string[];
  destinationName?: string;
  priceFromPaise?: number;
  /** Packages: trip length, and the inclusion lines the filters match on. */
  durationDays?: number;
  durationNights?: number;
  inclusions?: string[];
  /** Experiences only. */
  durationHours?: number;
  rating?: number;
  ratingCount: number;
  soldOut: boolean;
  lowStock: boolean;
  /** The product's cover photo; null when it has none yet. */
  image?: Media | null;
}

export interface SearchResponse {
  total: number;
  hits: SearchHit[];
  facets: Partial<Record<"type" | "destination" | "tags" | "price" | "drive" | "duration" | "inclusion", Array<{ key: string; count: number }>>>;
  /** Asked for with `stats=true`: the highest price and how many results have reviews. */
  stats?: { priceMaxPaise?: number; rated: number };
  zeroResult: boolean;
}

export interface Departure {
  departureId: string;
  date: string;
  endDate: string | null;
  status: "OPEN" | "CLOSED" | "CANCELLED";
  available: number;
  moreThanCap: boolean;
  lowStock: boolean;
}

export interface QuoteResponse {
  quoteId: string;
  expiresAt: string;
  currency: string;
  totalPaise: number;
  lines: Array<{ lineId: string; title: string; productType: string; amountPaise: number }>;
  breakdown: Array<{ label: string; amountPaise: number }>;
  appliedOffers: Array<{ id: string; label: string; discountPaise: number }>;
  rejectedOffers: Array<{ code: string; reason: string }>;
}

export interface CartItem {
  id: string;
  productType: string;
  productId: string;
  departureId: string | null;
  adults: number;
  children: number;
  title?: string;
  [k: string]: unknown;
}

export interface BookingItem {
  id: string;
  productType: string;
  productId: string;
  title: string;
  qty: number;
  totalPaise: number;
  status: string;
  departureId: string | null;
  /** A package or experience booked with its dates to be confirmed may carry the day the customer would like to go. */
  meta?: { preferredDate?: string };
}

/** The company that sold the trip, printed on its invoice and shown on the booking. */
export interface Issuer {
  name: string;
  address: string;
  gstin: string;
  phone: string;
}

/** What the customer actually bought, shown on the booking page. */
export interface TripDetail {
  productId: string;
  productType: string;
  slug: string | null;
  summary: string | null;
  destination: string | null;
  venue: string | null;
  durationDays: number | null;
  durationNights: number | null;
  inclusions: string[];
  exclusions: string[];
  days: Array<{ dayNumber: number; title: string | null; description: string | null }>;
  departure: { startDate: string; endDate: string | null } | null;
}

export interface Booking {
  /** Booked by a consultant and paid through a payment link. */
  viaConsultant?: boolean;
  /** Foreign-currency amounts actually charged at the gateway (the booking itself is in INR). */
  charges?: Array<{ currency: string; amountMinor: number; basePaise: number }>;
  id: string;
  ref: string;
  status: string;
  totalPaise: number;
  paidPaise: number;
  refundedPaise: number;
  currency: string;
  holdExpiresAt: string | null;
  tripStartDate: string | null;
  tripEndDate: string | null;
  contact: { phone: string | null; email: string | null };
  items: BookingItem[];
  travellers: Array<{ id: string; firstName: string; lastName: string; status: string }>;
  createdAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  reservations?: Array<{ kind: string; supplier: string; pnr: string; status: string; tickets: string[] }>;
  /** A change waiting for the customer's payment. */
  pendingModification?: { id: string; kind: string; deltaPaise: number; feePaise: number } | null;
  /** The trip itself: itinerary, inclusions and the dates booked. */
  trip?: TripDetail[];
  /** Who sold it: legal name, address, GSTIN and the support number. */
  issuer?: Issuer;
}

export interface PaymentOrder {
  orderId: string;
  gateway: string;
  gatewayOrderId: string;
  amountPaise: number;
  currency: string;
  purpose: string;
  checkout: Record<string, unknown>;
  /** Set when paying in a foreign currency: what the gateway actually charges (minor units). */
  charge?: { currency: string; amountMinor: number };
  /** Set once wallet balance is applied: amountPaise is still the full amount due, the card pays remainingPaise. */
  wallet?: { appliedPaise: number; remainingPaise: number };
  /** Fly Points on this payment (their value is also in `wallet`, so the card pays remainingPaise). */
  points?: { points: number; valuePaise: number };
  plan: { kind: "FULL" | "TOKEN"; payNowPaise: number; balancePaise: number; balanceDueAt?: string };
}

export interface Traveller {
  id: string;
  firstName: string;
  lastName: string;
  dob: string;
  gender?: string | null;
  nationality?: string | null;
  passportLast4?: string | null;
  isPrimary: boolean;
}

export interface Me {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  locale: string;
  /** ISO 3166-1 alpha-2; drives the price currency after an explicit choice. */
  country?: string | null;
  roles: string[];
}

export interface BlogSummary {
  slug: string;
  title: string;
  summary: string | null;
  category: string | null;
  tags: string[];
  author: string | null;
  publishedAt: string | null;
  /** Pinned articles lead the list. */
  featured: boolean;
  /** 0 when the article has no body yet. */
  readingMinutes: number;
  image: Media | null;
}

export interface BlogPost extends BlogSummary {
  body: unknown;
  updatedAt: string | null;
  /** Empty fields fall back to the title and summary. */
  seo: { title: string | null; description: string | null };
  /** The article refers to these by position: ![caption](1) is the first. */
  gallery: Array<Media & { caption: string | null }>;
}
