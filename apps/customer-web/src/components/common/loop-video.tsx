"use client";
import { useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui/kit";
import type { Media } from "@/types/api";

const localPosters: Record<string, string> = {
  "Scenic Ladakh Mountain Road Trip Adventure": "/images/ladakh-5.webp",
  "Adventure in Scenic Nubra Valley River": "/images/ladakh-2.webp",
  "Scenic Drive through the Majestic Himalayas": "/images/india-ladakh.webp",
};

const stillOnly = () => {
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches || !!conn?.saveData;
};

/**
 * A short silent loop that costs no more than a photo up front: the poster frame shows at once (same size as a photo),
 * the video file is fetched a screen ahead (when `play` is on) so it is buffered before it scrolls in, starts only once it
 * can play through without stopping, and pauses off screen. Small slots get the 480p loop. With reduced motion or
 * Save-Data only the poster is shown.
 * `play={false}` keeps a hidden layer (a cross-fade stack) on its poster without downloading anything.
 */
export function LoopVideo({ media, className, priority, play = true }: { media: Media; className?: string; priority?: boolean; play?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<string | undefined>(undefined);
  const [visible, setVisible] = useState(false);
  const [near, setNear] = useState(false);
  // The poster loads like a lazy photo: right away for the first screen, otherwise when it comes within a screen of view,
  // and in the size the slot needs (a small card does not download the large frame).
  const [poster, setPoster] = useState<string | undefined>(undefined);
  const pickPoster = (el: HTMLElement) => {
    const local = media.url.includes("/demo-videos/") && localPosters[media.alt ?? ""];
    if (local) return local;
    const wide = el.getBoundingClientRect().width * Math.min(2, window.devicePixelRatio || 1);
    const bySize = [...media.variants].sort((a, b) => a.width - b.width);
    return (bySize.find((v) => v.width >= wide) ?? bySize[bySize.length - 1])?.webp;
  };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (priority) setPoster((p) => p ?? pickPoster(el));
    const ahead = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        setPoster((p) => p ?? pickPoster(el));
        setNear(true);
      },
      { rootMargin: "100% 0px" },
    );
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), { rootMargin: priority ? "200px" : "100px", threshold: 0.15 });
    ahead.observe(el);
    io.observe(el);
    return () => {
      ahead.disconnect();
      io.disconnect();
    };
    // the variants are fixed for a given media
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priority, media.id]);

  // Pick and start fetching the loop a screen ahead, so it is buffered by the time it is seen.
  useEffect(() => {
    const el = ref.current;
    const loops = media.loops ?? [];
    if (!el || src || !near || !play || loops.length === 0 || stillOnly()) return;
    const wide = el.getBoundingClientRect().width * Math.min(2, window.devicePixelRatio || 1);
    const bySize = [...loops].sort((a, b) => a.height - b.height);
    setSrc((bySize.find((l) => l.height * (16 / 9) >= wide) ?? bySize[bySize.length - 1]!).url);
  }, [near, play, src, media.loops]);

  // Play while on screen, once enough is buffered to play through; pause otherwise.
  useEffect(() => {
    const el = ref.current;
    if (!el || !src) return;
    if (!visible || !play) {
      el.pause();
      return;
    }
    const start = () => void el.play().catch(() => undefined);
    if (el.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) start();
    else el.addEventListener("canplay", start, { once: true });
    return () => el.removeEventListener("canplay", start);
  }, [visible, play, src]);

  return (
    <video
      ref={ref}
      src={src}
      poster={poster}
      muted
      loop
      playsInline
      preload={src ? "auto" : "none"}
      disablePictureInPicture
      disableRemotePlayback
      aria-label={media.alt ?? undefined}
      width={media.width ?? undefined}
      height={media.height ?? undefined}
      className={cx("bg-[#0e1b2b] object-cover", className)}
    />
  );
}
