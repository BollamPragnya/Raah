"use client";
import { useSearchParams } from "next/navigation";
import { CategoryLoader } from "@/components/common/category-loader";
import { ExperiencesLoadingPage } from "@/components/search/experiences-loading-page";

/**
 * The /search loading screen. One route serves every search type, so this reads the URL to pick that type's loader:
 * holidays, stays, cruises and each Experiences category get their own; everything else gets the general one.
 */
export function SearchLoading() {
  const sp = useSearchParams();
  const type = sp.get("type");
  if (type === "experience")
    return (
      <ExperiencesLoadingPage
        tag={sp.get("tags") ?? ""}
        initial={{ q: sp.get("q") ?? "", minPrice: sp.get("minPrice") ?? "", maxPrice: sp.get("maxPrice") ?? "", sort: sp.get("sort") ?? "relevance", hideSoldOut: sp.get("hideSoldOut") === "on" }}
      />
    );
  if (type === "package") return <CategoryLoader category="package" />;
  if (type === "stay") return <CategoryLoader category="stay" />;
  if (type === "cruise") return <CategoryLoader category="cruise" />;
  return <CategoryLoader category="other" />;
}
