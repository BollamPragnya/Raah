import { readdirSync } from "node:fs";
import { join } from "node:path";
import { ChevronLeft, ChevronRight, SlidersHorizontal } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { SearchFilterForm } from "@/components/search/search-filter-form";
import { HitCard } from "@/components/search/cards";
import { TrackEvent } from "@/components/common/analytics";
import { Button, Card, Empty, Field, Input, LinkButton, Select } from "@/components/ui/kit";
import { PageHeader } from "@/components/ui/page-header";
import { qs } from "@/lib/api";
import { publicGet } from "@/lib/public-api";
import type { SearchResponse } from "@/types/api";
import { HolidayExplorer } from "@/components/search/holiday-explorer";
import { ExperienceExplorer } from "@/components/search/experience-explorer";
import { ExperiencesLoadingPage } from "@/components/search/experiences-loading-page";
import { FIRST_PAGE, parseHolidayQuery } from "@/lib/holiday-filters";
import { loadHolidayFacets, loadHolidayPage } from "@/lib/holiday-search";

export const metadata: Metadata = { title: "Search" };

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);
const PAGE_SIZE = 12;
const TITLES: Record<string, string> = { package: "Holiday packages", experience: "Experiences" };

/**
 * Category tile images dropped into public/images as experiences-<category>.jpg (or .jpeg, .png, .webp), e.g.
 * experiences-trekking.jpg, by category slug. A category without one shows a cover from its experiences.
 */
function experienceCategoryImages(): Record<string, string> {
  try {
    return Object.fromEntries(readdirSync(join(process.cwd(), "public", "images")).flatMap((file) => {
      const match = /^experiences-([a-z-]+)\.(?:jpe?g|png|webp)$/.exec(file);
      return match ? [[match[1]!, file]] : [];
    }));
  } catch {
    return {};
  }
}

/** Loads every experience for the explorer (search hits carry the tags and duration it filters on); suspends until the API calls settle. */
async function ExperienceResults({ sp }: { sp: Params }) {
  const first = await publicGet<SearchResponse>("search?type=experience&pageSize=50", 30);
  const hits = [...(first?.hits ?? [])];
  let unavailable = !first;
  for (let p = 2; first && p <= Math.ceil(first.total / 50); p++) {
    const batch = await publicGet<SearchResponse>(`search?type=experience&pageSize=50&page=${p}`, 30);
    if (!batch) { unavailable = true; break; }
    hits.push(...batch.hits);
  }
  return <ExperienceExplorer key={JSON.stringify(sp)} tag={one(sp.tags) ?? ""} experiences={hits} categoryImages={experienceCategoryImages()} showAllCategories={one(sp.categories) === "all"} unavailable={unavailable} initial={{ q: one(sp.q) ?? "", minPrice: one(sp.minPrice) ?? "", maxPrice: one(sp.maxPrice) ?? "", sort: one(sp.sort) ?? "relevance", hideSoldOut: one(sp.hideSoldOut) === "on" }} />;
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const q = one(sp.q);
  const type = one(sp.type);
  if (type === "experience") {
    const results = <ExperienceResults sp={sp} />;
    // Each Experiences category shows its own full-page loader while the experiences load; keyed so every new
    // search shows it again.
    const initial = { q: one(sp.q) ?? "", minPrice: one(sp.minPrice) ?? "", maxPrice: one(sp.maxPrice) ?? "", sort: one(sp.sort) ?? "relevance", hideSoldOut: one(sp.hideSoldOut) === "on" };
    return (
      <Suspense key={JSON.stringify(sp)} fallback={<ExperiencesLoadingPage tag={one(sp.tags) ?? ""} initial={initial} />}>
        {results}
      </Suspense>
    );
  }
  if (type === "package") {
    // The first page only: the search API filters, sorts and pages, and "Load more" reads the rest as it is wanted.
    // A saved-holidays view waits for the browser's saved list, so it starts empty here and fills in on the client.
    const query = parseHolidayQuery((key) => one(sp[key]));
    const [first, facets] = await Promise.all([
      one(sp.saved) === "1" ? Promise.resolve({ total: 0, items: [], unavailable: false }) : loadHolidayPage({ ...query, ids: [] }, 1, FIRST_PAGE),
      loadHolidayFacets(query.destination),
    ]);
    return <HolidayExplorer key={JSON.stringify(sp)} initialItems={first.items} initialTotal={first.total} unavailable={first.unavailable} facets={facets} initial={{ q: query.q, budget: one(sp.maxPrice), sort: query.sort, category: query.tags, destination: query.destination, hideSoldOut: query.hideSoldOut, durations: query.durations.join(","), inclusions: query.inclusions.join(","), savedOnly: one(sp.saved) === "1", view: one(sp.view) === "list" ? "list" : "grid" }} />;
  }
  const sort = one(sp.sort) ?? "relevance";
  const page = Math.max(1, Number(one(sp.page) ?? 1) || 1);
  const maxRupees = Number(one(sp.maxPrice));
  const hideSoldOut = one(sp.hideSoldOut) === "on";

  const query = {
    q,
    type,
    sort,
    page,
    pageSize: PAGE_SIZE,
    destination: one(sp.destination),
    tags: one(sp.tags),
    maxPrice: Number.isFinite(maxRupees) && maxRupees > 0 ? maxRupees * 100 : undefined,
    hideSoldOut: hideSoldOut ? "true" : undefined,
    facets: "destination,type",
  };
  const res = await publicGet<SearchResponse>(`search${qs(query)}`, 30);

  const pageLink = (p: number) => `/search${qs({ ...Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, one(v)])), page: p })}`;
  const pages = res ? Math.ceil(res.total / PAGE_SIZE) : 0;
  const tag = one(sp.tags);
  const tagLabel = tag ? tag.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase()) : "";
  const title = tag && type === "experience" ? `${tagLabel} experiences` : q ? `Results for “${q}”` : ((type && TITLES[type]) ?? "Explore every trip");

  return (
    <div>
      <PageHeader eyebrow="Find your trip" title={title} subtitle={res && res.total > 0 ? `${res.total} ${res.total === 1 ? "match" : "matches"}, all with prices that include taxes.` : "Search holidays and experiences."} />
      <div className="grid gap-8 lg:grid-cols-[17rem_1fr]">
        <Card className="p-5 lg:sticky lg:top-24 lg:self-start">
          <p className="mb-4 flex items-center gap-2 font-bold">
            <SlidersHorizontal className="size-4 text-primary" aria-hidden /> Refine
          </p>
          <SearchFilterForm>
            <Field label="Search">
              <Input name="q" defaultValue={q} placeholder="Destination or trip" />
            </Field>
            <Field label="Type">
              <Select name="type" defaultValue={type ?? ""}>
                <option value="">Everything</option>
                <option value="package">Holiday packages</option>
                <option value="experience">Experiences</option>
              </Select>
            </Field>
            {tag && <input type="hidden" name="tags" value={tag} />}
            <Field label="Max price (INR)">
              <Input name="maxPrice" type="text" inputMode="numeric" defaultValue={Number.isFinite(maxRupees) && maxRupees > 0 ? maxRupees : ""} />
            </Field>
            <Field label="Sort by">
              <Select name="sort" defaultValue={sort}>
                <option value="relevance">Best match</option>
                <option value="price_asc">Price: low to high</option>
                <option value="price_desc">Price: high to low</option>
                <option value="rating">Rating</option>
                <option value="duration">Duration</option>
              </Select>
            </Field>
            <label className="flex items-center gap-2.5 text-sm font-medium">
              <input type="checkbox" name="hideSoldOut" defaultChecked={hideSoldOut} className="size-4 accent-primary" /> Hide sold out
            </label>
            <Button type="submit" className="w-full">
              Apply filters
            </Button>
          </SearchFilterForm>
        </Card>

        <section aria-live="polite">
          {q && res && <TrackEvent name="search" props={{ query: q.slice(0, 100), results: res.total, type: type ?? "" }} />}
          {!res ? (
            <Empty title="Search is unavailable right now">Please try again in a moment.</Empty>
          ) : res.total === 0 ? (
            <Empty title={q ? `Nothing found for "${q}"` : "No results"}>
              <p>Try fewer filters, or let a consultant find something for you.</p>
              <div className="mt-5">
                <LinkButton href={`/callback${qs({ interest: q, source: "ZERO_RESULT" })}`}>Request a callback</LinkButton>
              </div>
            </Empty>
          ) : (
            <>
              <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {res.hits.map((h) => (
                  <HitCard key={`${h.type}-${h.id}`} hit={h} />
                ))}
              </div>
              {pages > 1 && (
                <nav aria-label="Pagination" className="mt-10 flex items-center justify-center gap-3 text-sm">
                  {page > 1 && (
                    <Link className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface px-4 py-2.5 font-semibold hover:border-primary/40 hover:bg-primary-soft" href={pageLink(page - 1)}>
                      <ChevronLeft className="size-4" aria-hidden /> Previous
                    </Link>
                  )}
                  <span className="font-medium text-muted">
                    Page {page} of {pages}
                  </span>
                  {page < pages && (
                    <Link className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface px-4 py-2.5 font-semibold hover:border-primary/40 hover:bg-primary-soft" href={pageLink(page + 1)}>
                      Next <ChevronRight className="size-4" aria-hidden />
                    </Link>
                  )}
                </nav>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
