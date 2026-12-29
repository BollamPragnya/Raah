"use client";
import { ExperienceSearchLoader } from "@/components/common/category-loader";
import { ExperienceExplorer } from "@/components/search/experience-explorer";

type Filters = { q: string; minPrice: string; maxPrice: string; sort: string; hideSoldOut: boolean };

/**
 * What an Experiences search shows while it loads, including on a page refresh: the Experiences page itself (hero,
 * filters and tabs, no results yet) behind the category's loader, so the overlay dims this page rather than a blank one.
 */
export function ExperiencesLoadingPage({ tag, initial }: { tag: string; initial: Filters }) {
  return (
    <>
      <ExperienceExplorer loading tag={tag} experiences={[]} unavailable={false} initial={initial} />
      <ExperienceSearchLoader tag={tag} />
    </>
  );
}
