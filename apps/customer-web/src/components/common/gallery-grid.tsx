"use client";
import { Expand } from "lucide-react";
import { useState } from "react";
import { Photo } from "@/components/common/media";
import { PhotoViewer } from "@/components/common/photo-viewer";
import type { GalleryItem } from "@/types/api";

/** The photo / video gallery of a catalogue page: photos open full screen, videos play in place. */
export function GalleryGrid({ items, title }: { items: GalleryItem[]; title?: string }) {
  const photos = items.filter((g) => g.kind === "image" && !g.embed);
  const [viewing, setViewing] = useState<number | null>(null);
  return (
    <>
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {items.map((g) => (
          <li key={g.id} className="overflow-hidden rounded-2xl border border-border bg-surface">
            {g.embed ? (
              <iframe src={g.url} title={g.caption ?? "Video"} className="aspect-video w-full bg-black" allow="fullscreen; picture-in-picture" allowFullScreen loading="lazy" />
            ) : g.kind === "video" ? (
              <video src={g.url} controls preload="metadata" className="aspect-video w-full bg-black object-cover" />
            ) : (
              <button type="button" onClick={() => setViewing(photos.findIndex((p) => p.id === g.id))} aria-label={`View photo: ${g.alt || g.caption || "photo"}`} className="group relative block w-full overflow-hidden">
                <Photo media={g} className="aspect-video w-full transition-transform duration-300 group-hover:scale-105" />
                <span className="absolute right-2 top-2 grid size-8 place-items-center rounded-full bg-black/55 text-white opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
                  <Expand className="size-4" aria-hidden />
                </span>
              </button>
            )}
            {g.caption && <p className="px-3 py-2 text-xs text-muted">{g.caption}</p>}
          </li>
        ))}
      </ul>
      {viewing !== null && viewing >= 0 && <PhotoViewer photos={photos} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} title={title} />}
    </>
  );
}
