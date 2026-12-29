"use client";
import { Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { CategoryLoader, type Category } from "@/components/common/category-loader";

const CALLBACK_TYPES: Category[] = ["trek", "experience", "cruise", "stay", "package", "destination"];

/**
 * Loading screen for an experience page or a callback request. A loading screen runs before the page's data arrives,
 * so it goes by the address: the experience slug, or the callback's `type` and `interest`.
 */
function ResolvedLoading({ from }: { from: "experience" | "callback" }) {
  const params = useParams<{ slug?: string }>();
  const sp = useSearchParams();
  if (from === "experience") return <CategoryLoader category="experience" name={params.slug ?? ""} />;
  const type = sp.get("type") as Category | null;
  return <CategoryLoader category={type && CALLBACK_TYPES.includes(type) ? type : "other"} name={sp.get("interest") ?? ""} />;
}

/** Query parameters may suspend during prerendering, including inside a route loading fallback. */
export function TrekAwareLoading({ from }: { from: "experience" | "callback" }) {
  return <Suspense fallback={<CategoryLoader category="other" />}><ResolvedLoading from={from} /></Suspense>;
}
