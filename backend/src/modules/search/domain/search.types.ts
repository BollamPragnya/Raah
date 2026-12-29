export type SearchDocType = 'package' | 'experience' | 'cruise' | 'stay' | 'destination';
export const SEARCH_DOC_TYPES: readonly SearchDocType[] = ['package', 'experience', 'destination'];

export interface SearchDoc {
  id: string;
  type: SearchDocType;
  slug: string;
  title: string;
  summary?: string;
  tags: string[];
  destinationSlug?: string;
  destinationName?: string;
  priceFromPaise?: number;
  durationDays?: number;
  /** Experiences are measured in hours. */
  durationHours?: number;
  /** Trip facts the storefront filters on, so it does not have to read every trip's page. */
  durationNights?: number;
  /** A holiday's inclusion lines ("Daily breakfast", "Airport transfers"). */
  inclusions?: string[];
  /** Which inclusion types (Flights, Hotels, Meals ...) those lines cover; what the inclusions filter matches. */
  inclusionTypes?: string[];
  /** A cruise's line, ship and ports, and the most guests one of its cabins takes. */
  cruiseLine?: string;
  shipName?: string;
  embarkPort?: string;
  disembarkPort?: string;
  maxCabinOccupancy?: number;
  rating?: number;
  ratingCount: number;
  /** 0..1: popularity proxy (recent confirmed bookings, normalised). */
  conversion: number;
  /** 0..1: our margin on the product (normalised markup). */
  margin: number;
  location?: { lat: number; lon: number };
  /** Minutes by road from each origin city code (precomputed at index time). */
  driveMinutes: Record<string, number>;
  nextDeparture?: string; // YYYY-MM-DD
  soldOut: boolean;
  lowStock: boolean;
  /** Cover photo id (resolved to a URL when results are returned). */
  imageId?: string;
}

export interface RankingWeights {
  /** How much each signal can lift a result's text score. 0 disables the signal. */
  conversion: number;
  rating: number;
  margin: number;
  /** Lift for products with seats left over sold-out ones. */
  availability: number;
}

export const DEFAULT_WEIGHTS: RankingWeights = { conversion: 0.5, rating: 0.4, margin: 0.2, availability: 0.3 };

export type SortKey = 'relevance' | 'price_asc' | 'price_desc' | 'rating' | 'duration';

export interface SearchRequest {
  q?: string;
  types?: SearchDocType[];
  destination?: string; // slug
  tags?: string[];
  minPricePaise?: number;
  maxPricePaise?: number;
  /** Only things reachable from this origin within maxDriveHours. */
  origin?: string;
  maxDriveHours?: number;
  hideSoldOut?: boolean;
  /** Only these products (a visitor's saved holidays). */
  ids?: string[];
  /** Trip-length bands (see trip-facets.ts); a product matching any one passes. */
  durations?: string[];
  /** Inclusion types; a product must cover every one. */
  inclusions?: string[];
  sort?: SortKey;
  page?: number;
  pageSize?: number;
  facets?: SearchFacet[];
  /** Also return the highest price and how many results are rated (sizes a budget slider, decides on a rating sort). */
  stats?: boolean;
}

export type SearchFacet = 'type' | 'destination' | 'tags' | 'price' | 'drive' | 'duration' | 'inclusion';

export interface SearchHit {
  id: string;
  type: SearchDocType;
  slug: string;
  title: string;
  summary?: string;
  tags: string[];
  destinationName?: string;
  priceFromPaise?: number;
  durationDays?: number;
  durationHours?: number;
  durationNights?: number;
  inclusions?: string[];
  cruiseLine?: string;
  shipName?: string;
  embarkPort?: string;
  disembarkPort?: string;
  maxCabinOccupancy?: number;
  rating?: number;
  ratingCount: number;
  driveMinutes?: number;
  soldOut: boolean;
  lowStock: boolean;
  score: number;
  imageId?: string;
}

export interface FacetBucket {
  key: string;
  count: number;
}

export interface SearchResult {
  total: number;
  hits: SearchHit[];
  facets: Partial<Record<SearchFacet, FacetBucket[]>>;
  /** Present when the request asked for `stats`. */
  stats?: { priceMaxPaise?: number; rated: number };
  /** Terms we also matched through admin-defined synonyms (shown as "also searching for ..."). */
  expandedTerms: string[];
}

export interface Suggestion {
  text: string;
  type: SearchDocType;
  slug: string;
}

export interface SearchEngine {
  readonly name: string;
  ensureIndices(): Promise<void>;
  upsert(docs: SearchDoc[]): Promise<void>;
  remove(type: SearchDocType, id: string): Promise<void>;
  search(req: SearchRequest, ctx: { weights: RankingWeights; synonyms: string[][] }): Promise<SearchResult>;
  suggest(prefix: string, limit: number): Promise<Suggestion[]>;
  count(): Promise<number>;
}

export const SEARCH_ENGINE = Symbol('SEARCH_ENGINE');
