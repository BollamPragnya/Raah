import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { BookingFacade } from '../../booking';
import { CatalogueFacade, type HomeCatalogue, type HomePlace, MediaService, type MediaView } from '../../catalogue';
import { ServiceOffersService } from '../../offers';
import { InventoryService } from '../../inventory';
import { ReviewsService } from '../../reviews';
import { type FinderFilters, readSentence } from '../domain/assistant';
import { LONG_HOLIDAY_MIN_NIGHTS, MOODS, SHORT_BREAK_MAX_NIGHTS, matchesMood, popularSearches } from '../domain/home';

type Pkg = HomeCatalogue['packages'][number];
type Exp = HomeCatalogue['experiences'][number];
type Dest = HomeCatalogue['destinations'][number];

/** One card on the home page: a trip, an experience, a destination or a place to see. */
export interface HomeCard {
  kind: 'package' | 'experience' | 'destination' | 'place';
  key: string;
  href: string;
  title: string;
  summary?: string;
  location?: string;
  image: MediaView | null;
  priceFromPaise?: number;
  durationDays?: number;
  durationNights?: number;
  durationHours?: number;
  rating?: number;
  ratingCount: number;
  route?: string[];
  nextDeparture?: string;
  /** Seats left on the next departure (not summed across dates). */
  seatsLeft?: number;
  /** Group size of the next departure. */
  groupSize?: number;
  /** The next few dates that still have seats (YYYY-MM-DD). */
  dates?: string[];
  departures?: number;
  /** The trip includes a trip leader (from its inclusions). */
  leader?: boolean;
  tripCount?: number;
}

export interface HomeTab {
  key: string;
  label: string;
  cards: HomeCard[];
}

export interface HomeFeed {
  generatedAt: string;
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
  heroImages: Array<{ image: MediaView; label: string; href: string }>;
  /** The hero's departures board: the next dated departures with seats, soonest first. */
  board: Array<{ key: string; href: string; destination: string; title: string; date: string; durationDays?: number; durationHours?: number; priceFromPaise?: number; seatsLeft?: number }>;
  /** The hero's orbit: per destination (soonest departure first), the trip that leaves next, with its next dates and seats. */
  heroStops: Array<{
    key: string;
    place: string;
    placeHref: string;
    image: MediaView | null;
    trip: { title: string; href: string; durationDays?: number; durationNights?: number; durationHours?: number; priceFromPaise?: number; groupSize?: number; dates: Array<{ date: string; seatsLeft: number }> } | null;
  }>;
  popularSearches: string[];
  trending: HomeCard[];
  /** Travellers on a trip right now; before launch (nobody travelling yet) the departures opening soonest. */
  onTrip: { mode: 'live' | 'upcoming'; total: number; items: Array<HomeCard & { count: number }> };
  tripWorthy: HomeTab[];
  groupTours: HomeCard[];
  india: HomeCard[];
  pictures: HomeCard[];
  plans: HomeTab[];
  banners: Array<{ key: string; title: string; description?: string; image: MediaView | null; href: string; count: number }>;
  moods: HomeTab[];
  /** Events the admin marked as featured, soonest first. Empty hides the section. */
  events: HomeEvent[];
  /** Offer cards the admin published, in their sort order. Empty hides the offers strip entirely. */
  offers: HomeOffer[];
}

/** An offer card in the home strip. It belongs to one service and links to that service's page. */
export interface HomeOffer {
  id: string;
  service: string;
  title: string;
  subtitle: string | null;
  highlight: string | null;
  couponCode: string | null;
  href: string;
  image: MediaView | null;
  endsAt: string | null;
}

/** A dated event shown on the home page (festival, concert, race or show). */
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
  image: MediaView | null;
}

/** The header's destinations menu. */
/** One trip the Trip Finder can offer, with every date it leaves in the next six months. */
interface FinderTrip {
  card: HomeCard;
  destination: string;
  tags: string[];
  dates: string[];
}

/** GET /home/finder: what the Trip Finder can offer, all from the catalogue and departures. */
export interface FinderOptions {
  places: Array<{ slug: string; name: string; fromPaise?: number; trips: number }>;
  months: Array<{ key: string; label: string; departures: number }>;
  budgets: Array<{ label: string; minPaise?: number; maxPaise?: number; trips: number }>;
  moods: Array<{ key: string; label: string; trips: number }>;
  examples: string[];
}

/** GET /home/finder/match: what was understood and the trips that fit. */
export interface FinderMatch {
  understood: FinderFilters;
  count: number;
  trips: HomeCard[];
  /** The same filters on the search page. */
  searchHref: string;
}

export interface HomeMenu {
  india: Array<{ slug: string; name: string; fromPaise?: number; tripCount: number }>;
  international: Array<{ slug: string; name: string; fromPaise?: number; tripCount: number }>;
  themes: Array<{ label: string; href: string }>;
  topPicks: HomeCard[];
  experiences: Array<{ title: string; href: string; location: string }>;
  /** Published CMS pages, for the footer. */
  pages: Array<{ slug: string; title: string; href: string }>;
}

const DAY = 86_400_000;
const CACHE_MS = 60_000;
const isIndia = (country: string) => country.trim().toLowerCase() === 'india';

/** Other names a country's own destination goes by, keyed by the country as stored. */
const COUNTRY_NAMES: Record<string, string[]> = { 'united states': ['usa', 'us', 'united states of america'], 'united kingdom': ['uk', 'england'], 'united arab emirates': ['uae'] };
const REGIONS = new Set(['africa', 'europe', 'asia', 'oceania', 'scandinavia']);
/** A destination that is a whole country: not a state, city, park, cruise region or continent. */
const isCountry = (d: { name: string; country: string }): boolean => {
  const name = d.name.trim().toLowerCase();
  const country = d.country.trim().toLowerCase();
  return !REGIONS.has(name) && (name === country || (COUNTRY_NAMES[country]?.includes(name) ?? false));
};
const byRating = <T extends { rating: number | null; ratingCount: number }>(a: T, b: T) => (b.rating ?? 0) * Math.log2(2 + b.ratingCount) - (a.rating ?? 0) * Math.log2(2 + a.ratingCount);

/**
 * Builds the storefront home page from what is in the database: published catalogue, open departures, live bookings,
 * real search queries. Cached for a minute; every section is empty (and hidden) when there is no data.
 */
@Injectable()
export class HomeService {
  private cache?: { at: number; feed: HomeFeed; menu: HomeMenu; finder: FinderTrip[]; places: Array<{ slug: string; name: string; country: string; region: string | null; fromPaise?: number; aliases: string[] }> };

  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogue: CatalogueFacade,
    private readonly inventory: InventoryService,
    private readonly bookings: BookingFacade,
    private readonly reviews: ReviewsService,
    private readonly media: MediaService,
    private readonly serviceOffers: ServiceOffersService,
  ) {}

  async feed(): Promise<HomeFeed> {
    return (await this.load()).feed;
  }

  /**
   * Events the admin ticked as featured and that have not finished, soonest first. The home page hides the whole
   * section when this is empty, so an admin turns it on simply by featuring an event.
   */
  private async featuredEvents(): Promise<HomeEvent[]> {
    const rows = await this.prisma.event.findMany({
      where: { status: 'PUBLISHED', deletedAt: null, featured: true, endDate: { gte: new Date(new Date().toISOString().slice(0, 10)) } },
      orderBy: [{ sortOrder: 'asc' }, { startDate: 'asc' }],
      take: 6,
    });
    if (!rows.length) return [];
    const photos = await this.media.resolve(rows.map((r) => r.heroMediaId));
    return rows.map((e) => ({
      key: e.id,
      slug: e.slug,
      href: `/events/${e.slug}`,
      title: e.title,
      tagline: e.tagline,
      venue: e.venue,
      startDate: e.startDate.toISOString().slice(0, 10),
      endDate: e.endDate.toISOString().slice(0, 10),
      durationDays: e.durationDays,
      durationNights: e.durationNights,
      priceFromPaise: e.basePricePaise,
      originalPricePaise: e.originalPricePaise,
      priceNote: e.priceNote,
      seatsNote: e.seatsNote,
      image: e.heroMediaId ? (photos.get(e.heroMediaId) ?? null) : null,
    }));
  }

  async menu(): Promise<HomeMenu> {
    return (await this.load()).menu;
  }

  /** The Trip Finder's answer options, so every chip it shows has trips behind it. */
  async finderOptions(): Promise<FinderOptions> {
    const { finder, places } = await this.load();
    const today = new Date().toISOString().slice(0, 7);
    const months = new Map<string, number>();
    for (const t of finder) for (const d of t.dates) if (d.slice(0, 7) >= today) months.set(d.slice(0, 7), (months.get(d.slice(0, 7)) ?? 0) + 1);
    const prices = finder.map((t) => t.card.priceFromPaise).filter((p): p is number => p !== undefined).sort((a, b) => a - b);
    // Three bands at the real price thirds, rounded to friendly amounts, so no band is ever empty.
    const round = (p: number) => Math.max(500_000, Math.round(p / 500_000) * 500_000);
    const cut1 = prices.length ? round(prices[Math.floor(prices.length / 3)]!) : 0;
    const cut2 = prices.length ? round(prices[Math.floor((prices.length * 2) / 3)]!) : 0;
    const money = (p: number) => `₹${(p / 100).toLocaleString('en-IN')}`;
    const inBand = (min?: number, max?: number) => finder.filter((t) => t.card.priceFromPaise !== undefined && (min === undefined || t.card.priceFromPaise >= min) && (max === undefined || t.card.priceFromPaise <= max)).length;
    const budgets = cut1 && cut2 > cut1
      ? [
          { label: `Under ${money(cut1)}`, maxPaise: cut1, trips: inBand(undefined, cut1) },
          { label: `${money(cut1)} to ${money(cut2)}`, minPaise: cut1, maxPaise: cut2, trips: inBand(cut1, cut2) },
          { label: `${money(cut2)} and above`, minPaise: cut2, trips: inBand(cut2) },
        ].filter((b) => b.trips > 0)
      : [];
    const tripsAt = (slug: string) => finder.filter((t) => t.destination === slug).length;
    return {
      places: places.map((p) => ({ slug: p.slug, name: p.name, fromPaise: p.fromPaise, trips: tripsAt(p.slug) })).filter((p) => p.trips > 0).sort((a, b) => b.trips - a.trips),
      months: [...months].sort(([a], [b]) => a.localeCompare(b)).slice(0, 6).map(([key, departures]) => ({ key, label: new Date(`${key}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }), departures })),
      budgets,
      moods: MOODS.map((m) => ({ key: m.key, label: m.label, trips: finder.filter((t) => matchesMood(t.tags, m)).length })).filter((m) => m.trips > 0),
      examples: [
        places[0] && `${places[0].name} with family in ${[...months.keys()].sort()[0] ? new Date(`${[...months.keys()].sort()[0]}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', timeZone: 'UTC' }) : 'winter'}`,
        cut2 ? `Beach trip under ${money(cut2).replace(',000', 'k').replace('₹', '₹')}` : undefined,
        'Snow and mountains for a long weekend',
        'Honeymoon somewhere quiet',
      ].filter((x): x is string => !!x),
    };
  }

  /** Reads a sentence (if any), adds the chosen answers on top, and returns the trips that fit, soonest first. */
  async finderMatch(input: { q?: string; destination?: string; month?: string; minPaise?: number; maxPaise?: number; mood?: string; nightsMin?: number; nightsMax?: number }): Promise<FinderMatch> {
    const { finder, places } = await this.load();
    const read = input.q ? readSentence(input.q, places.map((p) => ({ slug: p.slug, name: p.name, aliases: p.aliases }))) : { moods: [] as string[] };
    const f: FinderFilters = {
      ...read,
      destination: input.destination ?? read.destination,
      month: input.month ?? read.month,
      minPaise: input.minPaise ?? read.minPaise,
      maxPaise: input.maxPaise ?? read.maxPaise,
      nights: input.nightsMin !== undefined || input.nightsMax !== undefined ? { min: input.nightsMin, max: input.nightsMax } : read.nights,
      moods: input.mood ? [input.mood] : read.moods,
    };
    const mood = (key: string) => MOODS.find((m) => m.key === key);
    const fits = finder.filter((t) => {
      const c = t.card;
      if (f.destination && t.destination !== f.destination) return false;
      if (f.month && !t.dates.some((d) => d.startsWith(f.month!))) return false;
      if (f.minPaise !== undefined && (c.priceFromPaise ?? 0) < f.minPaise) return false;
      if (f.maxPaise !== undefined && (c.priceFromPaise ?? Infinity) > f.maxPaise) return false;
      if (f.nights?.min !== undefined && (c.durationNights ?? 0) < f.nights.min) return false;
      if (f.nights?.max !== undefined && (c.durationNights ?? 0) > f.nights.max) return false;
      if (f.moods.length && !f.moods.some((k) => mood(k) && matchesMood(t.tags, mood(k)!))) return false;
      return true;
    });
    const first = (t: FinderTrip) => (f.month ? t.dates.find((d) => d.startsWith(f.month!)) : t.dates[0]) ?? '9999';
    const sorted = [...fits].sort((a, b) => first(a).localeCompare(first(b)) || (a.card.priceFromPaise ?? 0) - (b.card.priceFromPaise ?? 0));
    const qs = new URLSearchParams({ type: 'package' });
    if (f.destination) qs.set('destination', f.destination);
    if (f.maxPaise !== undefined) qs.set('maxPrice', String(Math.round(f.maxPaise / 100)));
    if (f.minPaise !== undefined) qs.set('minPrice', String(Math.round(f.minPaise / 100)));
    if (f.moods[0]) qs.set('tags', mood(f.moods[0])?.words[0] ?? f.moods[0]);
    return { understood: f, count: fits.length, trips: sorted.slice(0, 3).map((t) => ({ ...t.card, nextDeparture: first(t) === '9999' ? undefined : first(t) })), searchHref: `/search?${qs.toString()}` };
  }

  private async load() {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache;
    const built = await this.build();
    this.cache = { at: Date.now(), ...built };
    return this.cache;
  }

  private async build(): Promise<{ feed: HomeFeed; menu: HomeMenu; finder: FinderTrip[]; places: Array<{ slug: string; name: string; country: string; region: string | null; fromPaise?: number; aliases: string[] }> }> {
    const now = new Date();
    const [cat, departures, onTripRows, logged, reviewSummary, finderDepartures] = await Promise.all([
      this.catalogue.homeCatalogue(),
      this.inventory.upcomingDepartures(new Date(now.getTime() - DAY), new Date(now.getTime() + 60 * DAY)),
      this.bookings.travellersOnTrip(now),
      this.prisma.searchQueryLog.groupBy({ by: ['query'], where: { resultCount: { gt: 0 }, createdAt: { gte: new Date(now.getTime() - 30 * DAY) } }, _count: { _all: true }, orderBy: { _count: { query: 'desc' } }, take: 40 }),
      this.reviews.publishedSummary(),
      this.inventory.upcomingDepartures(now, new Date(now.getTime() + 180 * DAY), 3000),
    ]);

    // Every photo the page may show, resolved in one query.
    const imageIds = [
      ...cat.destinations.flatMap((d) => [d.imageId, ...d.places.map((p) => p.imageId)]),
      ...cat.packages.flatMap((p) => [p.imageId, ...p.places.map((h) => h.imageId)]),
      ...cat.experiences.map((e) => e.imageId),
      ...cat.collections.map((c) => c.imageId),
    ];
    const photos = await this.media.resolve(imageIds);
    // Photos, and videos that have been cut into loops (an unprocessed or embedded video cannot be shown in a card).
    const img = (id?: string): MediaView | null => {
      const m = id ? photos.get(id) : undefined;
      return m && (m.kind === 'image' || (!m.embed && m.loops.length > 0)) ? m : null;
    };

    // Seats per product over the next 60 days.
    const stock = new Map<string, { next: string; nextSeats: number; nextTotal: number; dates: string[]; slots: Array<{ date: string; seatsLeft: number }>; seatsLeft: number; departures: number; booked: number }>();
    for (const d of departures) {
      if (d.date < now.toISOString().slice(0, 10)) continue;
      const key = `${d.itemType}:${d.itemId}`;
      const s = stock.get(key) ?? { next: '', nextSeats: 0, nextTotal: 0, dates: [], slots: [], seatsLeft: 0, departures: 0, booked: 0 };
      if (d.seatsLeft > 0 && !s.next) {
        s.next = d.date;
        s.nextSeats = d.seatsLeft;
        s.nextTotal = d.total;
      }
      if (d.seatsLeft > 0 && s.dates.length < 3) {
        s.dates.push(d.date);
        s.slots.push({ date: d.date, seatsLeft: d.seatsLeft });
      }
      s.seatsLeft += Math.max(0, d.seatsLeft);
      s.departures += 1;
      s.booked += d.booked;
      stock.set(key, s);
    }

    const pkgCard = (p: Pkg): HomeCard => {
      const s = stock.get(`PACKAGE:${p.id}`);
      return {
        kind: 'package', key: `package:${p.id}`, href: `/packages/${p.slug}`, title: p.title, summary: p.summary ?? undefined, location: p.destinationName,
        image: img(p.imageId), priceFromPaise: p.pricePaise, durationDays: p.durationDays, durationNights: p.durationNights,
        rating: p.rating ?? undefined, ratingCount: p.ratingCount, route: p.route.slice(0, 6), nextDeparture: s?.next || undefined, seatsLeft: s?.next ? s.nextSeats : undefined, groupSize: s?.next ? s.nextTotal : undefined, dates: s?.dates.length ? s.dates : undefined, departures: s?.departures, leader: p.leader,
      };
    };
    const expCard = (e: Exp): HomeCard => {
      const s = stock.get(`EXPERIENCE:${e.id}`);
      return {
        kind: 'experience', key: `experience:${e.id}`, href: `/experiences/${e.slug}`, title: e.title, summary: e.summary ?? undefined, location: e.destinationName,
        image: img(e.imageId), priceFromPaise: e.pricePaise, durationHours: e.durationHours ?? undefined, rating: e.rating ?? undefined, ratingCount: e.ratingCount,
        nextDeparture: s?.next || undefined, seatsLeft: s?.next ? s.nextSeats : undefined, groupSize: s?.next ? s.nextTotal : undefined, dates: s?.dates.length ? s.dates : undefined,
      };
    };
    const destCard = (d: Dest): HomeCard => ({
      kind: 'destination', key: `destination:${d.id}`, href: `/destinations/${d.slug}`, title: d.name, summary: d.summary ?? undefined, location: d.region ?? d.country,
      image: img(d.imageId), priceFromPaise: d.fromPaise, ratingCount: 0, tripCount: d.tripCount,
    });
    const placeCard = (place: HomePlace, where: { name: string; href: string; key: string }): HomeCard => ({
      kind: 'place', key: `place:${where.key}:${place.name}`, href: where.href, title: place.name, summary: place.description, location: where.name, image: img(place.imageId), ratingCount: 0,
    });
    const withPhoto = (c: HomeCard) => !!c.image;
    // Cards with a photo first; ones without still show (with an illustrated placeholder) so a catalogue that has no photos yet never empties the page.
    const photosFirst = (cards: HomeCard[]): HomeCard[] => [...cards.filter(withPhoto), ...cards.filter((c) => !withPhoto(c))];

    const destinationById = new Map(cat.destinations.map((d) => [d.id, d]));
    const destinationBySlug = new Map(cat.destinations.map((d) => [d.slug, d]));
    const packages = cat.packages.map(pkgCard);
    const experiences = cat.experiences.map(expCard);

    // Trending: what sells (confirmed bookings feed the rating/conversion order elsewhere), then the best rated, with photos.
    const popular = [...cat.packages].sort(byRating).map(pkgCard);
    const trending = photosFirst(interleave(popular, [...cat.experiences].sort(byRating).map(expCard))).slice(0, 10);

    // Travellers on a trip right now, per destination; before launch, the departures that open soonest.
    const productDestination = new Map<string, Dest | undefined>([
      ...cat.packages.map((p) => [`PACKAGE:${p.id}`, destinationBySlug.get(p.destinationSlug)] as const),
      ...cat.experiences.map((e) => [`EXPERIENCE:${e.id}`, destinationBySlug.get(e.destinationSlug)] as const),
    ]);
    const live = new Map<string, number>();
    for (const r of onTripRows) {
      const d = productDestination.get(`${r.productType}:${r.productId}`);
      if (d) live.set(d.id, (live.get(d.id) ?? 0) + r.travellers);
    }
    const liveTotal = [...live.values()].reduce((a, b) => a + b, 0);
    const soon = new Map<string, { count: number; next: string }>();
    for (const [key, s] of stock) {
      const d = productDestination.get(key);
      if (!d || !s.next) continue;
      const cur = soon.get(d.id) ?? { count: 0, next: s.next };
      cur.count += s.departures;
      if (s.next < cur.next) cur.next = s.next;
      soon.set(d.id, cur);
    }
    const onTrip: HomeFeed['onTrip'] =
      liveTotal > 0
        ? { mode: 'live', total: liveTotal, items: [...live].sort((a, b) => b[1] - a[1]).map(([id, count]) => ({ ...destCard(destinationById.get(id)!), count })).slice(0, 12) }
        : { mode: 'upcoming', total: [...soon.values()].reduce((a, b) => a + b.count, 0), items: [...soon].sort((a, b) => a[1].next.localeCompare(b[1].next)).map(([id, s]) => ({ ...destCard(destinationById.get(id)!), count: s.count, nextDeparture: s.next })).slice(0, 12) };

    // Trip-worthy experiences: a tab per country (a destination named after its country, not a state, city or cruise region) with the places and experiences that have photos.
    const tripWorthy: HomeTab[] = cat.destinations
      .filter(isCountry)
      .map((d) => {
        const where = { name: d.name, href: `/destinations/${d.slug}`, key: d.slug };
        const fromPackages = cat.packages.filter((p) => p.destinationSlug === d.slug).flatMap((p) => p.places.map((h) => placeCard(h, { name: d.name, href: `/packages/${p.slug}`, key: p.slug })));
        const cards = uniqueBy(photosFirst([...d.places.map((h) => placeCard(h, where)), ...experiences.filter((e) => e.location === d.name), ...fromPackages]), (c) => c.image?.id ?? c.key).slice(0, 4);
        return { key: d.slug, label: d.name, cards };
      })
      .filter((t) => t.cards.length >= 2)
      .sort((a, b) => b.cards.length - a.cards.length)
      .slice(0, 8);

    // Group tours: trips our team tagged "group" with a fixed departure and seats left (any scheduled trip until some are tagged).
    const scheduled = packages.filter((p) => p.nextDeparture).sort((a, b) => a.nextDeparture!.localeCompare(b.nextDeparture!));
    const tagged = new Set(cat.packages.filter((p) => p.tags.some((t) => /group/i.test(t))).map((p) => `package:${p.id}`));
    const groupTours = photosFirst((scheduled.some((p) => tagged.has(p.key)) ? scheduled.filter((p) => tagged.has(p.key)) : scheduled)).slice(0, 8);

    // India you haven't seen yet: Indian destinations with a cover photo.
    const india = photosFirst(cat.destinations.filter((d) => isIndia(d.country)).map(destCard)).slice(0, 6);

    // Picture-perfect places: the named places our team added, one per destination first.
    const allPlaces = photosFirst([
      ...cat.destinations.flatMap((d) => d.places.map((h) => placeCard(h, { name: d.name, href: `/destinations/${d.slug}`, key: d.slug }))),
      ...cat.packages.flatMap((p) => p.places.map((h) => placeCard(h, { name: p.destinationName, href: `/packages/${p.slug}`, key: p.slug }))),
    ]);
    // Postcards: abroad first (India has its own gate), one place per destination in turn, with the destination's "from" price.
    const destByName = new Map(cat.destinations.map((d) => [d.name, d]));
    const abroad = (c: HomeCard) => !isIndia(destByName.get(c.location ?? '')?.country ?? 'India');
    const pictures = uniqueBy([...roundRobin(allPlaces.filter(abroad), (c) => c.location ?? ''), ...roundRobin(allPlaces.filter((c) => !abroad(c)), (c) => c.location ?? '')], (c) => c.image?.id ?? c.key)
      .slice(0, 10)
      .map((c) => ({ ...c, priceFromPaise: destByName.get(c.location ?? '')?.fromPaise }));

    // Pick what fits your plan.
    const plans: HomeTab[] = [
      { key: 'short', label: 'Short breaks', cards: photosFirst(packages.filter((p) => (p.durationNights ?? 0) <= SHORT_BREAK_MAX_NIGHTS)).slice(0, 8) },
      { key: 'long', label: 'Long holidays', cards: photosFirst(packages.filter((p) => (p.durationNights ?? 0) >= LONG_HOLIDAY_MIN_NIGHTS)).slice(0, 8) },
    ].filter((t) => t.cards.length > 0);

    const banners = cat.collections
      .filter((c) => c.itemCount > 0)
      .map((c) => ({ key: c.slug, title: c.name, description: c.description ?? undefined, image: img(c.imageId), href: `/collections/${c.slug}`, count: c.itemCount }))
      .filter((b) => b.image)
      .slice(0, 6);

    const moods: HomeTab[] = MOODS.map((m) => ({
      key: m.key,
      label: m.label,
      cards: photosFirst(interleave(cat.packages.filter((p) => matchesMood(p.tags, m)).map(pkgCard), cat.experiences.filter((e) => matchesMood(e.tags, m)).map(expCard))).slice(0, 8),
    })).filter((t) => t.cards.length > 0);

    // Hero photos: destinations first, then trips, no repeats.
    const heroImages = uniqueBy(
      [...cat.destinations.map((d) => ({ image: img(d.imageId), label: d.name, href: `/destinations/${d.slug}` })), ...cat.packages.map((p) => ({ image: img(p.imageId), label: p.destinationName, href: `/packages/${p.slug}` }))].filter(
        (h): h is { image: MediaView; label: string; href: string } => !!h.image,
      ),
      (h) => h.image.id,
    ).slice(0, 14);

    const board = [...packages, ...experiences]
      .filter((c) => c.nextDeparture && (c.seatsLeft ?? 0) > 0)
      .sort((a, b) => a.nextDeparture!.localeCompare(b.nextDeparture!) || a.title.localeCompare(b.title))
      .slice(0, 7)
      .map((c) => ({ key: c.key, href: c.href, destination: c.location ?? '', title: c.title, date: c.nextDeparture!, durationDays: c.durationDays, durationHours: c.durationHours, priceFromPaise: c.priceFromPaise, seatsLeft: c.seatsLeft }));

    // The orbit: destinations by soonest departure, each with the trip that leaves first there (destinations without one follow).
    const tripByKey = new Map([...packages, ...experiences].map((c) => [c.key, c]));
    const firstTrip = new Map<string, { card: HomeCard; slots: Array<{ date: string; seatsLeft: number }> }>();
    for (const [key, st] of stock) {
      const d = productDestination.get(key);
      const card = tripByKey.get(key.startsWith('PACKAGE:') ? `package:${key.slice(8)}` : `experience:${key.slice(11)}`);
      if (!d || !card || !st.next) continue;
      const cur = firstTrip.get(d.id);
      if (!cur || st.next < cur.card.nextDeparture! || (st.next === cur.card.nextDeparture && card.kind === 'package' && cur.card.kind !== 'package')) firstTrip.set(d.id, { card, slots: st.slots });
    }
    const orderedDest = [...cat.destinations].sort((a, b) => (firstTrip.get(a.id)?.card.nextDeparture ?? '9999').localeCompare(firstTrip.get(b.id)?.card.nextDeparture ?? '9999'));
    const heroStops: HomeFeed['heroStops'] = photosFirst(orderedDest.map(destCard))
      .slice(0, 5)
      .map((dc) => {
        const d = cat.destinations.find((x) => `destination:${x.id}` === dc.key)!;
        const t = firstTrip.get(d.id);
        return {
          key: d.slug,
          place: d.name,
          placeHref: `/destinations/${d.slug}`,
          image: dc.image,
          trip: t
            ? { title: t.card.title, href: t.card.href, durationDays: t.card.durationDays, durationNights: t.card.durationNights, durationHours: t.card.durationHours, priceFromPaise: t.card.priceFromPaise, groupSize: t.card.groupSize, dates: t.slots }
            : null,
        };
      });

    const seatsNext60 = [...stock.values()].reduce((n, s) => n + s.seatsLeft, 0);
    const events = await this.featuredEvents();
    // The storefront decides to show the strip purely on this being non-empty, so nothing published means no section.
    const offers = (await this.serviceOffers.live()).map((o) => ({
      id: o.id,
      service: o.service,
      title: o.title,
      subtitle: o.subtitle,
      highlight: o.highlight,
      couponCode: o.couponCode,
      href: o.href,
      image: o.image,
      endsAt: o.endsAt,
    }));
    const feed: HomeFeed = {
      generatedAt: now.toISOString(),
      stats: {
        destinations: cat.counts.destinations,
        indiaDestinations: cat.counts.indiaDestinations,
        internationalDestinations: cat.counts.destinations - cat.counts.indiaDestinations,
        trips: cat.counts.packages,
        experiences: cat.counts.experiences,
        // Only published reviews written by travellers count (product ratings can be imported or set by hand).
        reviews: reviewSummary,
        travellersOnTrip: liveTotal,
        departuresNext60: [...stock.values()].reduce((n, s) => n + s.departures, 0),
        seatsNext60,
      },
      heroImages,
      board,
      heroStops,
      popularSearches: popularSearches(
        logged.map((r) => ({ query: r.query, count: r._count._all })),
        [...cat.packages].sort(byRating).map((p) => ({ destinationName: p.destinationName, tags: p.tags })),
      ),
      trending,
      onTrip,
      tripWorthy,
      groupTours,
      india,
      pictures,
      plans,
      banners,
      moods,
      events,
      offers,
    };

    const menuDest = (d: Dest) => ({ slug: d.slug, name: d.name, fromPaise: d.fromPaise, tripCount: d.tripCount });
    const menu: HomeMenu = {
      india: cat.destinations.filter((d) => isIndia(d.country) && d.tripCount > 0).map(menuDest).slice(0, 14),
      international: cat.destinations.filter((d) => !isIndia(d.country) && d.tripCount > 0).map(menuDest).slice(0, 14),
      themes: MOODS.filter((m) => moods.some((t) => t.key === m.key)).map((m) => ({ label: `${m.label} trips`, href: `/search?type=package&tags=${encodeURIComponent(m.words[0]!)}` })),
      topPicks: photosFirst(popular).slice(0, 3),
      experiences: [...cat.experiences].sort(byRating).slice(0, 8).map((e) => ({ title: e.title, href: `/experiences/${e.slug}`, location: e.destinationName })),
      pages: cat.pages.map((p) => ({ ...p, href: `/${p.slug}` })),
    };
    // The Trip Finder's index: every trip and experience with the dates it still has seats on in the next six months.
    const datesByKey = new Map<string, string[]>();
    for (const d of finderDepartures) {
      if (d.seatsLeft <= 0) continue;
      const k = d.itemType === 'PACKAGE' ? `package:${d.itemId}` : d.itemType === 'EXPERIENCE' ? `experience:${d.itemId}` : '';
      if (k) datesByKey.set(k, [...(datesByKey.get(k) ?? []), d.date]);
    }
    const finder: FinderTrip[] = [
      ...cat.packages.map((p) => ({ card: pkgCard(p), destination: p.destinationSlug, tags: p.tags, dates: datesByKey.get(`package:${p.id}`) ?? [] })),
      ...cat.experiences.map((e) => ({ card: expCard(e), destination: e.destinationSlug, tags: e.tags, dates: datesByKey.get(`experience:${e.id}`) ?? [] })),
    ];
    // Other names people type for a destination: its country (abroad) and the towns in its places ("Old Manali" -> Manali).
    const placeWords = (name: string) => {
      const parts = name.split(/,\s*/);
      const last = parts[parts.length - 1]!.trim().split(' ');
      return [name, parts[parts.length - 1]!.trim(), last[last.length - 1]!].filter((w) => w.length >= 4 && !/^(lake|beach|beaches|island|islands|resorts?|shores?|sea|bay|gorge|town|halls|gates|fields|valley|falls|palace|temple|road|trip|day|night|walk|ride|tour|drive|winter|houseboat|backwaters)$/i.test(w));
    };
    const places = cat.destinations.map((d) => ({
      slug: d.slug, name: d.name, country: d.country, region: d.region, fromPaise: d.fromPaise,
      aliases: [...new Set([...(isIndia(d.country) ? [] : [d.country]), ...d.places.flatMap((h) => placeWords(h.name)), ...cat.packages.filter((p) => p.destinationSlug === d.slug).flatMap((p) => p.route.flatMap(placeWords))])],
    }));
    return { feed, menu, finder, places };
  }
}

function uniqueBy<T>(items: T[], key: (t: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((t) => (seen.has(key(t)) ? false : (seen.add(key(t)), true)));
}

/** a1, b1, a2, b2, ... so trips and experiences mix. */
function interleave<T>(a: T[], b: T[]): T[] {
  const out: T[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i]) out.push(a[i]!);
    if (b[i]) out.push(b[i]!);
  }
  return out;
}

/** One item from each group in turn, so no single destination fills a section. */
function roundRobin<T>(items: T[], group: (t: T) => string): T[] {
  const groups = new Map<string, T[]>();
  for (const t of items) groups.set(group(t), [...(groups.get(group(t)) ?? []), t]);
  const lists = [...groups.values()];
  const out: T[] = [];
  for (let i = 0; lists.some((l) => l[i]); i++) for (const l of lists) if (l[i]) out.push(l[i]!);
  return out;
}
