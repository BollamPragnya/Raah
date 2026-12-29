"use client";
import { cx } from "@/components/ui/kit";
import { useBrand } from "@/lib/brand-context";

/**
 * The Raah logo (public/images/anytymfly-logo-192.webp and -384.webp, transparent around the mark; the 480 and 960 px PNGs are the full-size originals).
 * The artwork has black lettering, so on dark backgrounds (`inverted`) it sits on a white card.
 */
export function Logo({ className, inverted = false, size = "md" }: { className?: string; inverted?: boolean; size?: "md" | "lg" }) {
  const brand = useBrand();
  const height = size === "lg" ? "h-20" : "h-[52px] sm:h-[60px]";
  if (brand) {
    return (
      <span className={cx("inline-flex items-center", inverted && "rounded-2xl bg-white px-3 py-2 shadow-sm", className)}>
        {brand.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- a business's own logo can live on any https host
          <img src={brand.logoUrl} alt={brand.name} className={cx("w-auto max-w-[220px] object-contain", height)} />
        ) : (
          <span className="text-xl font-extrabold tracking-tight text-primary">{brand.name}</span>
        )}
      </span>
    );
  }
  return (
    <span className={cx("inline-flex items-center", inverted && "rounded-2xl bg-white px-3 py-2 shadow-sm", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small static logo; next/image adds nothing here */}
      <img src="/raah-logo.svg" alt="Raah" width={180} height={52} className={cx("w-auto", size === "lg" ? "h-16" : "h-11")} />
    </span>
  );
}
