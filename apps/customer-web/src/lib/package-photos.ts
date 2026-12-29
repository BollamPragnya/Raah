import data from "./holiday-photos.json";
import type { GalleryItem, PackageDetail } from "@/types/api";

export type PackagePhoto = GalleryItem & { author?: string; source?: string; license?: string; licenseUrl?: string };
const sourced = data as Record<string, Array<Omit<PackagePhoto, "kind" | "embed" | "mime">>>;
export function packagePhotos(p: PackageDetail): PackagePhoto[] {
  const itinerary = sourced[p.destination.slug] ?? Object.entries(sourced).find(([key]) => p.slug.includes(key))?.[1] ?? [];
  const bali = p.destination.slug === "bali" || p.slug.includes("bali");
  if (bali && itinerary.length) return itinerary.map(photo => ({ ...photo, kind: "image" as const, embed: false, mime: "image/webp" }));
  return [...(p.image ? [{ ...p.image, caption: `${p.destination.name} destination inspiration`, kind: "image" as const, embed: false, mime: "image/jpeg" }] : []), ...(p.gallery ?? []).filter(photo => photo.kind === "image"), ...itinerary.map(photo => ({ ...photo, kind: "image" as const, embed: false, mime: "image/webp" }))].filter((photo, i, all) => all.findIndex(other => other.url === photo.url) === i);
}
export function itineraryPhoto(photos: PackagePhoto[], text: string, fallback: number) {
  const normalise = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ");
  const ignored = new Set(["destination", "inspiration", "india", "travel", "holiday", "package", "tour", "scenic"]);
  const dayWords = new Set(normalise(text).split(" ").filter(word => word.length > 3 && !ignored.has(word)));
  const ranked = photos.map((photo, index) => ({ photo, index, score: normalise(photo.caption || photo.alt || "").split(" ").filter(word => word.length > 3 && dayWords.has(word)).length })).sort((a, b) => b.score - a.score || a.index - b.index);
  return (ranked[0]?.score ?? 0) > 0 ? ranked[0].photo : photos[fallback % Math.max(1, photos.length)];
}
