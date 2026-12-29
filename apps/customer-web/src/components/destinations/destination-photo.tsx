"use client";

import { useState, type CSSProperties } from "react";
import type { Media } from "@/types/api";
import { cx } from "@/components/ui/kit";

/** Destination-only image renderer that falls back to the approved local visual if an external host fails. */
export function DestinationPhoto({ media, fallback, className, priority, focalPoint }: { media: Media; fallback: Media; className?: string; priority?: boolean; focalPoint?: { desktop: string; mobile: string } }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const current = failedUrl === media.url ? fallback : media;
  const srcSet = current.variants.map((variant) => `${variant.webp} ${variant.width}w`).join(", ");

  const style = focalPoint ? { "--destination-focus": focalPoint.desktop, "--destination-focus-mobile": focalPoint.mobile } as CSSProperties : undefined;
  const onError = () => {
    if (current.url !== fallback.url) setFailedUrl(media.url);
  };

  return (
    // eslint-disable-next-line @next/next/no-img-element -- catalogue URLs can be external and are already CDN-sized
    <img
      src={current.url}
      srcSet={srcSet || undefined}
      sizes="(min-width: 1024px) 33vw, 100vw"
      alt={current.alt ?? ""}
      width={current.width ?? undefined}
      height={current.height ?? undefined}
      loading={priority ? "eager" : "lazy"}
      className={cx("object-cover", className)}
      style={style}
      onError={onError}
    />
  );
}
