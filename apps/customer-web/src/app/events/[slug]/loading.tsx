import { BrandLoader } from "@/components/common/brand-loader";

/** Shown while this page streams in. It sits below the layout's existence check, so a missing event still gets a 404. */
export default function Loading() {
  return <BrandLoader title="Getting the line-up" subtitle="Dates, stay and entry for this event" fullScreen />;
}
