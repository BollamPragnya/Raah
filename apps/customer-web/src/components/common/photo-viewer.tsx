"use client";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";
import { imageCrossOrigin } from "@/components/common/media";
import { cx } from "@/components/ui/kit";
import type { Media } from "@/types/api";

export type ViewerPhoto = Media & { caption?: string | null };

/** The sharpest rendition for a full-screen view (the largest resized copy, else the original). */
const bestUrl = (p: ViewerPhoto) => (p.variants.length ? p.variants.reduce((a, b) => (b.width > a.width ? b : a)).webp : p.url);

/**
 * Full-screen photo viewer: large photo, previous / next, counter, caption, thumbnails. Keyboard: left / right arrows
 * and Escape. Touch: swipe left / right. The page behind does not scroll while it is open.
 */
export function PhotoViewer({ photos, index, onIndex, onClose, title }: { photos: ViewerPhoto[]; index: number; onIndex: (i: number) => void; onClose: () => void; title?: string }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const touchX = useRef<number | null>(null);
  const count = photos.length;
  const go = useCallback((by: number) => onIndex((index + by + count) % count), [index, count, onIndex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [go, onClose]);

  const photo = photos[index];
  if (!photo) return null;
  const text = photo.caption || photo.alt;

  return (
    <div role="dialog" aria-modal="true" aria-label={title ? `Photos of ${title}` : "Photos"} className="fixed inset-0 z-[100] flex flex-col bg-black text-white" onClick={onClose}>
      <div className="flex items-center justify-between px-4 py-3 sm:px-6" onClick={(e) => e.stopPropagation()}>
        <p className="text-sm text-white/80">
          {title && <span className="font-semibold text-white">{title} · </span>}
          {index + 1} / {count}
        </p>
        <button ref={closeRef} type="button" aria-label="Close photos" onClick={onClose} className="grid size-10 place-items-center rounded-full bg-white/10 transition hover:bg-white/20">
          <X className="size-5" aria-hidden />
        </button>
      </div>

      <div
        className="relative flex min-h-0 flex-1 items-center justify-center px-2 sm:px-16"
        onTouchStart={(e) => (touchX.current = e.touches[0]?.clientX ?? null)}
        onTouchEnd={(e) => {
          const start = touchX.current;
          const end = e.changedTouches[0]?.clientX;
          touchX.current = null;
          if (start !== null && end !== undefined && Math.abs(end - start) > 40) go(end < start ? 1 : -1);
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- catalogue media is served (and resized) by the CDN */}
        <img key={photo.id} src={bestUrl(photo)} crossOrigin={imageCrossOrigin(bestUrl(photo))} alt={photo.alt ?? ""} className="max-h-full max-w-full rounded-lg object-contain shadow-2xl" onClick={(e) => e.stopPropagation()} />
        {count > 1 && (
          <>
            <button type="button" aria-label="Previous photo" onClick={(e) => { e.stopPropagation(); go(-1); }} className="absolute left-2 top-1/2 hidden size-11 -translate-y-1/2 place-items-center rounded-full bg-white/15 backdrop-blur transition hover:bg-white/30 sm:left-4 sm:grid">
              <ChevronLeft className="size-6" aria-hidden />
            </button>
            <button type="button" aria-label="Next photo" onClick={(e) => { e.stopPropagation(); go(1); }} className="absolute right-2 top-1/2 hidden size-11 -translate-y-1/2 place-items-center rounded-full bg-white/15 backdrop-blur transition hover:bg-white/30 sm:right-4 sm:grid">
              <ChevronRight className="size-6" aria-hidden />
            </button>
          </>
        )}
      </div>

      <div className="space-y-3 px-4 pb-4 pt-3 sm:px-6" onClick={(e) => e.stopPropagation()}>
        {text && <p className="text-center text-sm text-white/85">{text}</p>}
        {count > 1 && (
          <ul className="flex justify-center gap-2 overflow-x-auto pb-1">
            {photos.map((p, i) => (
              <li key={p.id} className="shrink-0">
                <button type="button" aria-label={`Photo ${i + 1}`} aria-current={i === index} onClick={() => onIndex(i)} className={cx("block overflow-hidden rounded-md ring-2 transition", i === index ? "ring-white" : "opacity-55 ring-transparent hover:opacity-100")}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- small thumbnail from the CDN */}
                  <img src={p.variants[0]?.webp ?? p.url} crossOrigin={imageCrossOrigin(p.variants[0]?.webp ?? p.url)} alt="" className="h-12 w-16 object-cover sm:h-14 sm:w-20" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
