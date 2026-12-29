import "server-only";
import { publicGet } from "./public-api";
import { withDevIndiaPackageImage } from "./dev-india-package-images";
import { DURATIONS, INCLUSION_NAMES, holidaySearchPath, type HolidayCard, type HolidayFacets, type HolidayPage, type HolidayQuery } from "./holiday-filters";
import type { Departure, PackageDetail, SearchResponse } from "@/types/api";

/**
 * One page of holidays. The search API does the filtering, sorting and paging, so only the holidays about to be shown are
 * read in full (photos, tags and the next departure dates), instead of every holiday in the catalogue.
 */
export async function loadHolidayPage(query: HolidayQuery, page: number, pageSize: number): Promise<HolidayPage> {
  const found = await publicGet<SearchResponse>(holidaySearchPath(query, page, pageSize), 30);
  if (!found) return { total: 0, items: [], unavailable: true };
  const from = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const until = new Date();
  until.setFullYear(until.getFullYear() + 1);
  const to = until.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const items = await Promise.all(found.hits.map(async (hit): Promise<HolidayCard> => {
    const [detail, departures] = await Promise.all([
      publicGet<PackageDetail>(`packages/${encodeURIComponent(hit.slug)}`, 120).then((d) => (d ? withDevIndiaPackageImage(d) : null)),
      publicGet<Departure[]>(`availability?itemType=PACKAGE&itemId=${encodeURIComponent(hit.id)}&from=${from}&to=${to}`, 15),
    ]);
    return { hit, detail, departures };
  }));
  return { total: found.total, items, unavailable: false };
}

/** What the filters offer, counted over every holiday (within one destination when the page is scoped to it). */
export async function loadHolidayFacets(destination: string): Promise<HolidayFacets | null> {
  const scope = destination ? `&destination=${encodeURIComponent(destination)}` : "";
  const found = await publicGet<SearchResponse>(`search?type=package&pageSize=1&facets=tags,duration,inclusion&stats=true${scope}`, 60);
  if (!found) return null;
  const counts = (key: "duration" | "inclusion", names: readonly string[]) => Object.fromEntries(names.map((name) => [name, found.facets[key]?.find((b) => b.key === name)?.count ?? 0]));
  return {
    themes: (found.facets.tags ?? []).map((b) => b.key.trim().toLowerCase()).filter((t) => t && t !== "usd" && !t.startsWith("usd:")).sort(),
    durations: counts("duration", DURATIONS.map((d) => d.id)),
    inclusions: counts("inclusion", INCLUSION_NAMES),
    maxBudget: found.stats?.priceMaxPaise ? Math.ceil(found.stats.priceMaxPaise / 100) : 0,
    anyRated: (found.stats?.rated ?? 0) > 0,
  };
}
