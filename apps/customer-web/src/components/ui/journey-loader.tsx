"use client";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { BrandLoader } from "@/components/common/brand-loader";
import { Button, cx } from "@/components/ui/kit";

export type LoaderKind =
  "flights" | "hotels" | "holidays" | "buses" | "trains" | "general";

const LOADER_MESSAGES: Record<LoaderKind, string> = {
  flights: "Searching flights…",
  hotels: "Finding the perfect stay…",
  holidays: "Preparing your holiday…",
  buses: "Searching buses…",
  trains: "Searching trains…",
  general: "Preparing your journey…",
};

const LOADER_SUBTITLES: Record<LoaderKind, string> = {
  flights: "Finding the best routes and fares for you",
  hotels: "Comparing rooms and rates for you",
  holidays: "Gathering the best packages for you",
  buses: "Finding the best routes and seats for you",
  trains: "Checking available trains and seats",
  general: "Just a moment",
};

export interface JourneyLoaderProps {
  /** Picks the status message; `label` overrides the main line. */
  kind?: LoaderKind;
  label?: string;
  /** Kept for existing callers; the loader always covers the whole page now. */
  fullScreen?: boolean;
  /** When given, a Retry button is offered once the request is taking unusually long. */
  onRetry?: () => void;
  /** After this long the loader says the request is slow instead of animating silently. */
  slowAfterMs?: number;
  className?: string;
}

/**
 * Branded full-page loading screen, the same one Flights uses. Mount it while a page or request is loading and
 * unmount it when it settles; the page behind is dimmed and locked until then.
 */
export function JourneyLoader({ kind = "general", label, onRetry, slowAfterMs, className }: JourneyLoaderProps) {
  return (
    <BrandLoader
      fullScreen
      title={label ?? LOADER_MESSAGES[kind]}
      subtitle={LOADER_SUBTITLES[kind]}
      onRetry={onRetry}
      slowAfterMs={slowAfterMs}
      className={className}
    />
  );
}

/** Shown in the same slot as the loader when the request failed or timed out. */
export function LoaderError({
  message,
  onRetry,
  className,
}: {
  message: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cx(
        "flex min-h-[18rem] flex-col items-center justify-center gap-4 rounded-2xl border border-border bg-gradient-to-b from-white to-accent-soft px-6 py-10 text-center",
        className,
      )}
    >
      <span className="flex size-14 items-center justify-center rounded-full bg-white text-accent shadow-card">
        <TriangleAlert className="size-7" aria-hidden />
      </span>
      <div>
        <p className="text-lg font-bold">We could not load this</p>
        <p className="mt-1 max-w-md text-sm text-muted">{message}</p>
      </div>
      {onRetry && (
        <Button onClick={onRetry}>
          <RefreshCw className="size-4" aria-hidden /> Try again
        </Button>
      )}
    </div>
  );
}
