import type { DestinationSummary, Media } from "@/types/api";

export type DestinationRegion = "india" | "international" | "islands";
export type DestinationFocalPoint = { desktop: string; mobile: string };

/** Subject-aware crops for the 30 approved India destination photographs. */
export const indiaDestinationFocalPoints: Readonly<Record<string, DestinationFocalPoint>> = {
  "andaman-islands": { desktop: "50% 58%", mobile: "54% 52%" },
  darjeeling: { desktop: "50% 55%", mobile: "52% 48%" },
  goa: { desktop: "50% 58%", mobile: "52% 52%" },
  "golden-triangle": { desktop: "50% 48%", mobile: "50% 48%" },
  "himachal-pradesh": { desktop: "50% 55%", mobile: "56% 50%" },
  "india-cruises": { desktop: "50% 55%", mobile: "48% 50%" },
  kashmir: { desktop: "50% 56%", mobile: "52% 50%" },
  kaziranga: { desktop: "50% 48%", mobile: "54% 46%" },
  kerala: { desktop: "50% 58%", mobile: "54% 52%" },
  ladakh: { desktop: "50% 55%", mobile: "58% 50%" },
  manali: { desktop: "50% 50%", mobile: "52% 48%" },
  meghalaya: { desktop: "50% 45%", mobile: "52% 42%" },
  munnar: { desktop: "50% 57%", mobile: "52% 50%" },
  nainital: { desktop: "50% 50%", mobile: "50% 48%" },
  "north-east-india": { desktop: "50% 45%", mobile: "52% 42%" },
  ooty: { desktop: "50% 52%", mobile: "54% 48%" },
  rajasthan: { desktop: "50% 57%", mobile: "52% 48%" },
  shimla: { desktop: "50% 46%", mobile: "54% 42%" },
  "shimla-and-manali": { desktop: "50% 52%", mobile: "55% 47%" },
  sikkim: { desktop: "50% 42%", mobile: "50% 42%" },
  "south-india": { desktop: "50% 34%", mobile: "50% 28%" },
  "spiti-valley": { desktop: "50% 55%", mobile: "55% 50%" },
  uttarakhand: { desktop: "50% 50%", mobile: "54% 46%" },
  karnataka: { desktop: "50% 56%", mobile: "50% 50%" },
  maharashtra: { desktop: "50% 52%", mobile: "48% 48%" },
  "tamil-nadu": { desktop: "50% 34%", mobile: "50% 28%" },
  "andhra-pradesh": { desktop: "50% 54%", mobile: "50% 52%" },
  "jammu-and-kashmir": { desktop: "50% 57%", mobile: "52% 50%" },
  "andaman-and-nicobar": { desktop: "50% 54%", mobile: "52% 50%" },
  gujarat: { desktop: "50% 64%", mobile: "52% 58%" },
};

export function destinationFocalPoint(slug: string): DestinationFocalPoint {
  return indiaDestinationFocalPoints[slug] ?? { desktop: "50% 50%", mobile: "50% 50%" };
}

export const indiaDestinationDetailHeroOverrides = {
  "andhra-pradesh": {
    id: "destination-detail-andhra-pradesh",
    url: "https://images.unsplash.com/photo-1717585163277-c071677f949c?auto=format&fit=crop&q=84&w=1920",
    alt: "A wide green mountain valley and road in Araku, Andhra Pradesh",
    width: null,
    height: null,
    variants: [],
    source: "https://unsplash.com/photos/a-view-of-a-mountain-range-with-a-road-in-the-foreground-s77VWJAIXsw",
    license: "Unsplash License",
  },
  "golden-triangle": {
    id: "destination-detail-golden-triangle",
    url: "https://images.unsplash.com/photo-1524492412937-b28074a5d7da?auto=format&fit=crop&q=84&w=1920",
    alt: "The Taj Mahal at sunrise in Agra",
    width: null,
    height: null,
    variants: [],
    source: "https://unsplash.com/photos/photo-of-taj-mahal-_WuPjE-MPHo",
    license: "Unsplash License",
  },
  manali: {
    id: "destination-detail-manali",
    url: "https://images.unsplash.com/photo-1597167231350-d057a45dc868?auto=format&fit=crop&q=84&w=1920",
    alt: "A broad Himalayan mountain valley near Manali",
    width: null,
    height: null,
    variants: [],
    source: "https://unsplash.com/photos/Xpwj1j1HX34",
    license: "Unsplash License",
  },
  nainital: {
    id: "destination-detail-nainital",
    url: "https://images.unsplash.com/photo-1732628913673-d92d669ba9b8?auto=format&fit=crop&q=84&w=1920",
    alt: "A wide aerial view of Nainital Lake and the surrounding hills",
    width: null,
    height: null,
    variants: [],
    source: "https://unsplash.com/photos/an-aerial-view-of-a-city-and-a-lake-Hs5wcNlvNik",
    license: "Unsplash License",
  },
  sikkim: {
    id: "destination-detail-sikkim",
    url: "https://images.unsplash.com/photo-1724600458551-7144f78ec0c0?auto=format&fit=crop&q=84&w=1920",
    alt: "Pelling Sky Walk and Buddhist pagoda in the Sikkim mountains",
    width: null,
    height: null,
    variants: [],
    source: "https://unsplash.com/photos/an-aerial-view-of-a-mountain-with-a-pagoda-on-top-I0wN-oUkHcc",
    license: "Unsplash License",
  },
} satisfies Record<string, Media & { source: string; license: string }>;

/** Detail-only wide replacements; cards and package photography keep their existing mappings. */
export function destinationHeroVisual(destination: Pick<DestinationSummary, "slug" | "name" | "country" | "image">): Media {
  return indiaDestinationDetailHeroOverrides[destination.slug as keyof typeof indiaDestinationDetailHeroOverrides] ?? destinationVisual(destination);
}

export const destinationRegions = {
  india: { title: "India", banner: "/images/india-explore-hero.webp", subtitle: "Discover incredible destinations, from mountains to beaches, heritage to adventures." },
  international: { title: "International", banner: "/images/destinations-international.webp", subtitle: "Discover iconic cities, local cultures and unforgettable escapes around the world." },
  islands: { title: "Islands", banner: "/images/destinations-islands.webp", subtitle: "Discover tropical getaways, turquoise waters and beautiful island escapes." },
} satisfies Record<DestinationRegion, { title: string; banner: string; subtitle: string }>;

const localImages: Record<string, string> = {
  ladakh: "/images/india-ladakh.webp",
  kashmir: "/images/india-kashmir.webp",
  rajasthan: "/images/india-rajasthan.webp",
  kerala: "/images/guides/alleppey.webp",
  sikkim: "/images/india-sikkim.webp",
  "western-ghats": "/images/india-western-ghats.webp",
  goa: "/images/india-goa.webp",
  "himachal-pradesh": "/images/india-himachal.webp",
};

export function destinationRegion(destination: Pick<DestinationSummary, "country" | "slug">): DestinationRegion {
  if (["india", "in", "ind"].includes(destination.country.trim().toLowerCase())) return "india";
  if (["maldives", "bali", "mauritius", "seychelles", "fiji"].includes(destination.slug)) return "islands";
  return "international";
}

/** Use the same image for a destination's card and its detail-page banner. */
export function destinationVisual(destination: Pick<DestinationSummary, "slug" | "name" | "country" | "image">): Media {
  if (destination.image?.loops?.length && localImages[destination.slug]) return destinationFallbackVisual(destination);
  if (destination.image && !/google\.[^/]+\/search/.test(destination.image.url)) return destination.image;
  return destinationFallbackVisual(destination);
}

/** Approved local image used when catalogue media is missing or its external host cannot serve it. */
export function destinationFallbackVisual(destination: Pick<DestinationSummary, "slug" | "name" | "country">): Media {
  const local = localImages[destination.slug];
  return { id: `destination-visual-${destination.slug}`, url: local ?? destinationRegions[destinationRegion(destination)].banner, alt: `${destination.name} travel inspiration`, width: null, height: null, variants: [] };
}
