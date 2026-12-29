import { Suspense } from "react";
import { CategoryLoader } from "@/components/common/category-loader";
import { SearchLoading } from "./search-loading";

/** Shown while this page streams in; picks the loader that matches the search being opened. */
export default function Loading() {
  return <Suspense fallback={<CategoryLoader category="other" />}><SearchLoading /></Suspense>;
}
