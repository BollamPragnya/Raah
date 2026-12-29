import { BrandLoader } from "@/components/common/brand-loader";

/** Trekking search loading screen; `fullScreen` covers the whole site like the other loaders. */
export function TrekkingLoader({ fullScreen = false, className }: { fullScreen?: boolean; className?: string }) {
  return (
    <BrandLoader
      title="Finding trekking experiences…"
      subtitle="Discovering top trails and best activities for you"
      fullScreen={fullScreen}
      className={className}
    />
  );
}
