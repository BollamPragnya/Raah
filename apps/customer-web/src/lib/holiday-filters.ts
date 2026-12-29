import type { Departure, PackageDetail, SearchHit } from "@/types/api";

/**
 * The holiday list shows a page at a time: the first FIRST_PAGE holidays, then MORE_PAGE more each time "Load more" is
 * pressed. FIRST_PAGE is a multiple of MORE_PAGE, so the next batch is always page (shown / MORE_PAGE + 1) of size MORE_PAGE.
 */
export const FIRST_PAGE = 24;
export const MORE_PAGE = 12;

// These ids and names are the ones the search API accepts (backend/src/modules/search/domain/trip-facets.ts).
export const DURATIONS = [
  { id: "short", label: "Up to 3 days" },
  { id: "medium", label: "4 – 6 days" },
  { id: "long", label: "7 – 10 days" },
  { id: "extended", label: "More than 10 days" },
] as const;
export const INCLUSION_NAMES = ["Flights", "Hotels", "Meals", "Transfers", "Sightseeing"] as const;

export const SORTS = ["relevance", "price_asc", "price_desc", "rating", "duration"] as const;

export interface HolidayQuery {
  q: string;
  /** Rupees per person; undefined means any budget. */
  budget?: number;
  /** One trip theme (tag); empty means all. */
  tags: string;
  destination: string;
  hideSoldOut: boolean;
  durations: string[];
  inclusions: string[];
  /** A visitor's saved holidays, when only those are wanted. */
  ids: string[];
  sort: string;
}

/** One holiday card: the search hit, its page details (photos, tags) and, when known, its departure dates. */
export interface HolidayCard {
  hit: SearchHit;
  detail: PackageDetail | null;
  departures: Departure[] | null;
}

/** What the filters offer, counted over the whole catalogue (not just the page shown). */
export interface HolidayFacets {
  themes: string[];
  durations: Record<string, number>;
  inclusions: Record<string, number>;
  /** Highest price in rupees (sizes the budget slider); 0 when no holiday is priced. */
  maxBudget: number;
  anyRated: boolean;
}

export interface HolidayPage {
  total: number;
  items: HolidayCard[];
  unavailable: boolean;
}

const list = (value: string | undefined, allowed: readonly string[]) => (value ?? "").split(",").map((v) => v.trim()).filter((v) => allowed.includes(v));

/** Reads the visitor-facing parameters (the same ones the /search URL carries) into a query. */
export function parseHolidayQuery(get: (key: string) => string | undefined): HolidayQuery {
  const budget = Number(get("maxPrice"));
  const sort = get("sort") ?? "relevance";
  return {
    q: (get("q") ?? "").trim().slice(0, 120),
    budget: Number.isFinite(budget) && budget > 0 ? Math.floor(budget) : undefined,
    tags: (get("tags") ?? "").trim().slice(0, 80),
    destination: (get("destination") ?? "").trim().slice(0, 80),
    hideSoldOut: get("hideSoldOut") === "on" || get("hideSoldOut") === "true",
    durations: list(get("durations"), DURATIONS.map((d) => d.id)),
    inclusions: list(get("inclusions"), INCLUSION_NAMES),
    ids: (get("ids") ?? "").split(",").map((v) => v.trim()).filter((v) => /^[\w-]{1,64}$/.test(v)).slice(0, 100),
    sort: (SORTS as readonly string[]).includes(sort) ? sort : "relevance",
  };
}

/** The visitor-facing parameters for a query, for the page URL and for our own /api/holidays route. */
export function holidayParams(query: HolidayQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.budget) params.set("maxPrice", String(query.budget));
  if (query.tags) params.set("tags", query.tags);
  if (query.destination) params.set("destination", query.destination);
  if (query.hideSoldOut) params.set("hideSoldOut", "on");
  if (query.durations.length) params.set("durations", query.durations.join(","));
  if (query.inclusions.length) params.set("inclusions", query.inclusions.join(","));
  if (query.ids.length) params.set("ids", query.ids.join(","));
  if (query.sort !== "relevance") params.set("sort", query.sort);
  return params;
}

/** The search API's own parameters (prices there are in paise). */
export function holidaySearchPath(query: HolidayQuery, page: number, pageSize: number): string {
  const params = new URLSearchParams({ type: "package", page: String(page), pageSize: String(pageSize) });
  if (query.q) params.set("q", query.q);
  if (query.budget) params.set("maxPrice", String(query.budget * 100));
  if (query.tags) params.set("tags", query.tags);
  if (query.destination) params.set("destination", query.destination);
  if (query.hideSoldOut) params.set("hideSoldOut", "true");
  if (query.durations.length) params.set("durations", query.durations.join(","));
  if (query.inclusions.length) params.set("inclusions", query.inclusions.join(","));
  if (query.ids.length) params.set("ids", query.ids.join(","));
  if (query.sort !== "relevance") params.set("sort", query.sort);
  return `search?${params}`;
}
