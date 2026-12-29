import { MapPin } from "lucide-react";
import { GalleryGrid } from "@/components/common/gallery-grid";
import { Photo } from "@/components/common/media";
import { Card } from "@/components/ui/kit";
import type { GalleryItem, Highlight } from "@/types/api";

/** "Stops along the way" and the photo / video gallery for a catalogue page. Renders nothing when neither exists. */
export function TripMedia({ gallery, highlights }: { gallery?: GalleryItem[]; highlights?: Highlight[] }) {
  const places = highlights ?? [];
  const items = gallery ?? [];
  if (places.length === 0 && items.length === 0) return null;
  return (
    <>
      {places.length > 0 && (
        <section aria-labelledby="places">
          <h2 id="places" className="mb-4 text-2xl font-extrabold tracking-tight">
            Stops along the way
          </h2>
          <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {places.map((h, i) => (
              <li key={i}>
                <Card className="flex h-full flex-col overflow-hidden">
                  {h.image && <Photo media={h.image} className="h-40 w-full" />}
                  <div className="space-y-1.5 p-5">
                    <h3 className="flex items-center gap-1.5 text-lg font-bold">
                      <MapPin className="size-4 shrink-0 text-primary" aria-hidden /> {h.name}
                    </h3>
                    {h.description && <p className="text-sm leading-6 text-muted">{h.description}</p>}
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      )}
      {items.length > 0 && (
        <section aria-labelledby="gallery">
          <h2 id="gallery" className="mb-4 text-2xl font-extrabold tracking-tight">
            Photos and videos
          </h2>
          <GalleryGrid items={items} />
        </section>
      )}
    </>
  );
}
