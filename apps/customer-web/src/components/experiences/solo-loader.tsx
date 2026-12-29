import { BrandLoader } from "@/components/common/brand-loader";

/** Solo Travel search loading screen; `fullScreen` covers the whole site like the other loaders. */
export function SoloLoader({ fullScreen = false, className }: { fullScreen?: boolean; className?: string }) {
  return (
    <BrandLoader
      title="Finding solo travel experiences…"
      subtitle="Discovering amazing destinations for your next adventure"
      fullScreen={fullScreen}
      className={className}
    />
  );
}
