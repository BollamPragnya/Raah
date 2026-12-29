import "server-only";

import type { DestinationSummary, Media } from "@/types/api";

export type DevIndiaPreviewImage = { slug: string; url: string; alt: string };

function commonsImage(slug: string, filename: string, alt: string): DevIndiaPreviewImage {
  return {
    slug,
    url: `https://commons.wikimedia.org/wiki/Special:Redirect/file/${encodeURIComponent(filename)}?width=1920`,
    alt,
  };
}

function unsplashImage(slug: string, imageId: string, alt: string): DevIndiaPreviewImage {
  return { slug, url: `https://images.unsplash.com/${imageId}?auto=format&fit=crop&q=82&w=1920`, alt };
}

// Preview-only projection of INDIA_DESTINATION_IMAGES. It is local because the
// customer-web Turbopack root intentionally excludes sibling applications.
export const DEV_INDIA_DESTINATION_IMAGES: readonly DevIndiaPreviewImage[] = [
  unsplashImage("andaman-islands", "photo-1586053226626-febc8817962f", "A tropical beach and blue water in the Andaman Islands"),
  unsplashImage("darjeeling", "photo-1677858741767-1776b8dcde52", "Lush green tea gardens beneath a blue sky in Darjeeling"),
  { slug: "goa", url: "https://images.unsplash.com/photo-1512343879784-a960bf40e7f2?auto=format&fit=crop&q=80&w=1920", alt: "A sunny beach in Goa" },
  commonsImage("golden-triangle", "Taj-Mahal CC0.jpg", "The Taj Mahal in Agra on India’s Golden Triangle"),
  unsplashImage("himachal-pradesh", "photo-1752138773421-dd9b4eec4ece", "A bright green Himalayan valley and river in Himachal Pradesh"),
  commonsImage("india-cruises", "Gateway-of-India.jpg", "Gateway of India beside Mumbai harbour"),
  commonsImage("kashmir", "DalLake.jpeg", "Dal Lake in Srinagar, Kashmir"),
  commonsImage("kaziranga", "The one-horned rhinoceros of Kaziranga National Park.jpg", "One-horned rhinoceros in Kaziranga National Park"),
  { slug: "kerala", url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/3/38/A_Houseboat_in_Backwaters_of_Kerala.jpg/1920px-A_Houseboat_in_Backwaters_of_Kerala.jpg", alt: "A traditional houseboat on the Kerala backwaters" },
  commonsImage("ladakh", "Himalayas Ladakh.jpg", "Snow-covered Himalayan peaks and rocky valley in Ladakh"),
  commonsImage("manali", "Manali pahad.jpg", "Mountain scenery around Manali"),
  { slug: "meghalaya", url: "https://upload.wikimedia.org/wikipedia/commons/3/3c/Nohkalikai_waterfall_from_distance.jpg", alt: "Nohkalikai waterfall in Meghalaya" },
  commonsImage("munnar", "Tea Fields Of Munnar, Kerala, India.jpg", "Green tea fields across Munnar"),
  commonsImage("nainital", "Bheemtal lake IMG 2025 05 17 12 42 52.jpg", "Bhimtal Lake in the Nainital district"),
  unsplashImage("north-east-india", "photo-1744794491135-ff6057af8698", "A clear waterfall surrounded by lush greenery in Meghalaya"),
  commonsImage("ooty", "Landscape of Ooty.jpg", "Green terraced hills around Ooty"),
  unsplashImage("rajasthan", "photo-1744386483168-19a698cce879", "Sunlit Jag Niwas palace on Lake Pichola in Udaipur, Rajasthan"),
  commonsImage("shimla", "View of Shimla.jpg", "Shimla city and Christ Church in the Himalayas"),
  commonsImage("shimla-and-manali", "Himachal Pradesh India.jpg", "A mountain valley in Himachal Pradesh between Shimla and Manali"),
  commonsImage("sikkim", "Buddha Statue in Ralong Monastery Sikkim.jpg", "Buddha statue at Ralong Monastery in Sikkim"),
  unsplashImage("south-india", "photo-1752467143911-dc7607fb8d86", "Brihadeeswara Temple tower in Thanjavur, South India"),
  commonsImage("spiti-valley", "Cold Desert of Spiti.jpg", "The dramatic cold-desert mountains of Spiti Valley"),
  commonsImage("uttarakhand", "Munsiyari uttarakhand.jpg", "Himalayan mountains at Munsiyari in Uttarakhand"),
  commonsImage("karnataka", "Hampi 8, Karnataka 05.jpg", "Historic Hampi in Karnataka"),
  commonsImage("maharashtra", "Gatewayofindia.jpg", "Gateway of India on Mumbai’s waterfront in Maharashtra"),
  commonsImage("tamil-nadu", "North Tower of Madurai Meenakshi Temple.jpg", "North tower of Meenakshi Temple in Tamil Nadu"),
  unsplashImage("andhra-pradesh", "photo-1717585163277-c071677f949c", "A wide green mountain valley and road in Araku, Andhra Pradesh"),
  unsplashImage("jammu-and-kashmir", "photo-1569852837213-00d97a707a83", "Traditional boats on Dal Lake in Srinagar, Jammu and Kashmir"),
  unsplashImage("andaman-and-nicobar", "photo-1780552099725-b8887bb2cf54", "An aerial tropical beach and turquoise ocean at Long Island in the Andaman and Nicobar Islands"),
  unsplashImage("gujarat", "photo-1628265036737-eb481ccf95bd", "The bright white Rann of Kutch beneath a blue sky in Gujarat"),
];

const previewBySlug = new Map(DEV_INDIA_DESTINATION_IMAGES.map((image) => [image.slug, image]));

/**
 * Development-only preview of the unapplied India destination image seed.
 * Remove this file and its two call sites after the seed has been applied.
 */
export function withDevIndiaDestinationImage<T extends Pick<DestinationSummary, "slug" | "name" | "country" | "image">>(destination: T): T {
  if (process.env.NODE_ENV !== "development") return destination;
  if (!["india", "in", "ind"].includes(destination.country.trim().toLowerCase())) return destination;
  const preview = previewBySlug.get(destination.slug);
  if (!preview) return destination;

  const image: Media = {
    id: `dev-india-destination-${destination.slug}`,
    url: preview.url,
    alt: preview.alt,
    width: null,
    height: null,
    variants: [],
  };
  return { ...destination, image };
}
