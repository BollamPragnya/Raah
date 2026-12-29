/**
 * Snapshot of manually curated International destination hero images.
 *
 * This deliberately records the Media.key values already used by the local
 * Admin Portal. The seed is conservative: a different existing hero is a
 * conflict, never an instruction to replace editorial media.
 */
export interface InternationalDestinationImage {
  slug: string;
  url: string;
}

export const INTERNATIONAL_DESTINATION_IMAGES: readonly InternationalDestinationImage[] = [
  { slug: 'abu-dhabi', url: 'https://images.unsplash.com/photo-1767268857719-fb82b2360afe?auto=format&fit=crop&w=1920&q=85' },
  { slug: 'africa', url: 'https://images.unsplash.com/photo-1614531341773-3bff8b7cb3fc?q=80&w=1332&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'asia-cruises', url: 'https://images.unsplash.com/photo-1775471954269-7cb1b15d2ff9?q=80&w=1171&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'australia', url: 'https://images.unsplash.com/photo-1624138784614-87fd1b6528f8?q=80&w=1333&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'australia-cruises', url: 'https://images.unsplash.com/photo-1523482580672-f109ba8cb9be?q=80&w=2130&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'bali', url: 'https://images.unsplash.com/photo-1537996194471-e657df975ab4?auto=format&fit=crop&w=1400&q=85' },
  { slug: 'bhutan', url: 'https://plus.unsplash.com/premium_photo-1661952578770-79010299a9f9?q=80&w=1170&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'dubai', url: 'https://images.unsplash.com/photo-1512453979798-5ea266f8880c?auto=format&fit=crop&w=1400&q=85' },
  { slug: 'egypt', url: 'https://images.unsplash.com/photo-1539768942893-daf53e448371?q=80&w=1171&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'europe', url: 'https://images.unsplash.com/photo-1485081669829-bacb8c7bb1f3?q=80&w=1170&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'europe-cruises', url: 'https://images.unsplash.com/photo-1768239475196-99f103b5fe42?q=80&w=1171&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'finland', url: 'https://images.unsplash.com/photo-1538332576228-eb5b4c4de6f5?q=80&w=1170&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'france', url: 'https://plus.unsplash.com/premium_photo-1718035557075-5111d9d906d2?q=80&w=1171&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'greece', url: 'https://images.unsplash.com/photo-1580502304784-8985b7eb7260?q=80&w=1170&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'iceland', url: 'https://images.unsplash.com/photo-1519092437326-bfd121eb53ae?q=80&w=1170&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'italy', url: 'https://images.unsplash.com/photo-1523365154888-8a758819b722?q=80&w=1169&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'japan', url: 'https://plus.unsplash.com/premium_photo-1666700698920-d2d2bba589f8?q=80&w=1332&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'kenya', url: 'https://images.unsplash.com/photo-1751813243026-e5eb5043286d?q=80&w=1332&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'malaysia', url: 'https://images.unsplash.com/photo-1762774365051-add54197be99?q=80&w=1170&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'maldives', url: 'https://images.unsplash.com/photo-1514282401047-d79a71a590e8?auto=format&fit=crop&w=1400&q=85' },
  { slug: 'masai-mara', url: 'https://images.unsplash.com/photo-1620693778087-2bced33a4a06?q=80&w=1332&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'nepal', url: 'https://images.unsplash.com/photo-1513614835783-51537729c8ba?q=80&w=1170&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'new-zealand', url: 'https://plus.unsplash.com/premium_photo-1661962302792-4b05d3e08513?q=80&w=1170&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'norway', url: 'https://images.unsplash.com/photo-1663428520845-056989f8a664?q=80&w=1171&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'paris', url: 'https://plus.unsplash.com/premium_photo-1661919210043-fd847a58522d?q=80&w=1171&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'philippines', url: 'https://images.unsplash.com/photo-1531761535209-180857e963b9?q=80&w=1074&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'qatar', url: 'https://images.unsplash.com/photo-1539475314840-751cecc1dacd?q=80&w=1170&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'scandinavia', url: 'https://plus.unsplash.com/premium_photo-1757100708310-c991afe87ad0?q=80&w=1170&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'seychelles', url: 'https://plus.unsplash.com/premium_photo-1661962432490-6188a6420a81?q=80&w=1170&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'singapore', url: 'https://images.unsplash.com/photo-1525625293386-3f8f99389edd?auto=format&fit=crop&w=1400&q=85' },
  { slug: 'south-africa', url: 'https://plus.unsplash.com/premium_photo-1697730061063-ad499e343f26?q=80&w=1332&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'south-pacific-cruises', url: 'https://images.unsplash.com/photo-1604988162322-d5d678a1d993?q=80&w=1074&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'sri-lanka', url: 'https://images.unsplash.com/photo-1519566335946-e6f65f0f4fdf?q=80&w=1170&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'switzerland', url: 'https://images.unsplash.com/photo-1531366936337-7c912a4589a7?auto=format&fit=crop&w=1400&q=85' },
  { slug: 'thailand', url: 'https://images.unsplash.com/photo-1528181304800-259b08848526?auto=format&fit=crop&w=1400&q=85' },
  { slug: 'turkey', url: 'https://plus.unsplash.com/premium_photo-1661963652315-d5a9d26637dd?q=80&w=1332&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'usa', url: 'https://plus.unsplash.com/premium_photo-1742450420554-b74be224f13b?q=80&w=1170&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
  { slug: 'vietnam', url: 'https://plus.unsplash.com/premium_photo-1661962821338-c07da63995f9?q=80&w=1332&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=NHwxMjA3fDA%3D' },
] as const;

const IMAGE_BY_SLUG = new Map(INTERNATIONAL_DESTINATION_IMAGES.map((image) => [image.slug, image]));

export interface InternationalDestinationSeedRow {
  id: string;
  slug: string;
  country: string;
  heroMediaId: string | null;
  heroMediaKey: string | null;
}

export interface InternationalDestinationImageSeedStore {
  listDestinations(): Promise<InternationalDestinationSeedRow[]>;
  findMediaByKey(key: string): Promise<{ id: string } | null>;
  createMedia(image: InternationalDestinationImage): Promise<{ id: string }>;
  setHeroIfMissing(destinationId: string, mediaId: string): Promise<boolean>;
}

export interface InternationalDestinationImageSeedReport {
  total: number;
  matched: string[];
  missing: string[];
  conflicts: string[];
  notFound: string[];
  planned: number;
  updated: number;
  mediaCreated: number;
  mediaReused: number;
}

function isIndia(country: string): boolean {
  return ['india', 'in', 'ind'].includes(country.trim().toLowerCase());
}

/** Dry-run by default. Existing editorial hero assignments always win. */
export async function seedInternationalDestinationImages(store: InternationalDestinationImageSeedStore, apply = false): Promise<InternationalDestinationImageSeedReport> {
  const rows = (await store.listDestinations()).filter((row) => !isIndia(row.country));
  const foundSlugs = new Set(rows.map((row) => row.slug));
  const report: InternationalDestinationImageSeedReport = {
    total: rows.length, matched: [], missing: [], conflicts: [],
    notFound: INTERNATIONAL_DESTINATION_IMAGES.filter((image) => !foundSlugs.has(image.slug)).map((image) => image.slug),
    planned: 0, updated: 0, mediaCreated: 0, mediaReused: 0,
  };
  const mediaIds = new Map<string, string>();

  for (const row of rows) {
    const image = IMAGE_BY_SLUG.get(row.slug);
    if (!image) {
      report.missing.push(row.slug);
      continue;
    }
    if (row.heroMediaKey === image.url) {
      report.matched.push(row.slug);
      continue;
    }
    if (row.heroMediaId) {
      report.conflicts.push(row.slug);
      continue;
    }

    report.planned++;
    if (!apply) continue;
    let mediaId = mediaIds.get(image.url);
    if (!mediaId) {
      const existing = await store.findMediaByKey(image.url);
      if (existing) {
        mediaId = existing.id;
        report.mediaReused++;
      } else {
        mediaId = (await store.createMedia(image)).id;
        report.mediaCreated++;
      }
      mediaIds.set(image.url, mediaId);
    }
    if (await store.setHeroIfMissing(row.id, mediaId)) report.updated++;
    else report.conflicts.push(row.slug);
  }
  return report;
}
