import { INDIA_DESTINATION_IMAGES, type IndiaDestinationImage } from './india-destination-image-seed';

export interface IndiaPackageImageSeedRow {
  id: string;
  slug: string;
  title: string;
  destinationSlug: string;
  destinationName: string;
  destinationCountry: string;
  itinerary: string[];
  heroMediaId: string | null;
  hasGallery: boolean;
}

const IMAGE_BY_SLUG = new Map(INDIA_DESTINATION_IMAGES.map((image) => [image.slug, image]));

function unsplashPackagePhoto(slug: string, imageId: string, alt: string, search: string): IndiaDestinationImage {
  return {
    slug,
    url: `https://images.unsplash.com/${imageId}?auto=format&fit=crop&q=82&w=1920`,
    alt,
    title: alt,
    author: 'Unsplash contributor',
    license: 'Unsplash License',
    licenseUrl: 'https://unsplash.com/license',
    source: `https://unsplash.com/s/photos/${search}`,
    mime: 'image/jpeg',
  };
}

/** Package-only photography. Destination cover/hero mappings remain untouched. */
export const INDIA_PACKAGE_PLACE_IMAGES: readonly IndiaDestinationImage[] = [
  unsplashPackagePhoto('pkg-goa-coast', 'photo-1614082242765-7c98ca0f3df3', 'Goa coastline and beach', 'goa'),
  unsplashPackagePhoto('pkg-goa-heritage', 'photo-1587922546307-776227941871', 'Portuguese heritage architecture in Goa', 'old-goa'),
  unsplashPackagePhoto('pkg-andaman-beach', 'photo-1507525428034-b723cf961d3e', 'Clear turquoise water and a tropical Andaman beach', 'andaman-islands'),
  unsplashPackagePhoto('pkg-andaman-island', 'photo-1544551763-46a013bb70d5', 'Snorkelling in clear tropical water around the Andaman Islands', 'andaman-snorkeling'),
  unsplashPackagePhoto('pkg-kerala-backwaters', 'photo-1611299074735-a2db673dd495', 'Palm-lined Kerala backwaters near Alleppey', 'kerala-backwaters'),
  unsplashPackagePhoto('pkg-kerala-houseboat', 'photo-1602216056096-3b40cc0c9944', 'Traditional houseboat on the Kerala backwaters', 'alleppey-houseboat'),
  unsplashPackagePhoto('pkg-ladakh-pangong', 'photo-1618906799848-70d730347d58', 'Blue Pangong Lake beneath the Ladakh mountains', 'pangong-lake'),
  unsplashPackagePhoto('pkg-ladakh-valley', 'photo-1506905925346-21bda4d32df4', 'High-altitude valley and mountains in Ladakh', 'ladakh'),
  unsplashPackagePhoto('pkg-ladakh-peaks', 'photo-1464822759023-fed622ff2c3b', 'Dramatic Himalayan peaks on a Ladakh journey', 'ladakh-mountains'),
  unsplashPackagePhoto('pkg-ladakh-road', 'photo-1585409677983-0f6c41ca9c3b', 'Mountain road through the high Himalayas', 'leh-ladakh-road'),
  unsplashPackagePhoto('pkg-manali-valley', 'photo-1626621341517-bbf3d9990a23', 'Green mountain valley around Manali', 'manali'),
  unsplashPackagePhoto('pkg-manali-mountains', 'photo-1571401835393-8c5f35328320', 'Snow mountains and valley near Manali', 'manali-mountains'),
  unsplashPackagePhoto('pkg-himachal-landscape', 'photo-1605649487212-47bdab064df7', 'Bright mountain landscape in Himachal Pradesh', 'himachal-pradesh'),
  unsplashPackagePhoto('pkg-himachal-winter', 'photo-1517299321609-52687d1bc55a', 'Snow-covered Himalayan village in winter', 'himachal-winter'),
  unsplashPackagePhoto('pkg-jaipur-fort', 'photo-1477587458883-47145ed94245', 'Amber Fort architecture in Jaipur', 'jaipur'),
  unsplashPackagePhoto('pkg-jaipur-palace', 'photo-1599661046289-e31897846e41', 'Ornate palace courtyard in Jaipur', 'jaipur-palace'),
  unsplashPackagePhoto('pkg-jaipur-city', 'photo-1534751516642-a1af1ef26a56', 'Historic pink architecture in Jaipur', 'jaipur-india'),
  unsplashPackagePhoto('pkg-rajasthan-heritage', 'photo-1548013146-72479768bada', 'Historic Rajasthan palace and fort architecture', 'rajasthan'),
  unsplashPackagePhoto('pkg-udaipur-lake', 'photo-1524230572899-a752b3835840', 'Lake and palace scenery in Udaipur', 'udaipur'),
  unsplashPackagePhoto('pkg-rishikesh', 'photo-1600011689032-8b628b8a8747', 'The Ganges and suspension bridge at Rishikesh', 'rishikesh'),
  unsplashPackagePhoto('pkg-corbett-wildlife', 'photo-1549366021-9f761d450615', 'Wildlife in the forests of Jim Corbett National Park', 'jim-corbett'),
  unsplashPackagePhoto('pkg-nainital-hills', 'photo-1501785888041-af3ef285b470', 'Green lake district hills around Nainital', 'nainital'),
  unsplashPackagePhoto('pkg-darjeeling-hills', 'photo-1622308644420-b20142dc993c', 'Darjeeling hills and Himalayan scenery', 'darjeeling'),
  unsplashPackagePhoto('pkg-kaziranga-wildlife', 'photo-1456926631375-92c8ce872def', 'Wildlife amid the grasslands of Kaziranga', 'kaziranga'),
  unsplashPackagePhoto('pkg-hampi-temples', 'photo-1590050752117-238cb0fb12b1', 'Ancient temples and boulders at Hampi', 'hampi'),
  { ...unsplashPackagePhoto('pkg-araku-valley', 'photo-1717585163315-02e3f0a96584', 'A winding road through the lush green hills of Araku Valley', 'araku-valley'), source: 'https://unsplash.com/photos/a-winding-road-surrounded-by-lush-green-hills-obnfVkzB650' },
  { ...unsplashPackagePhoto('pkg-nainital-aerial', 'photo-1732628913673-d92d669ba9b8', 'A wide aerial view of Nainital Lake and the surrounding hills', 'nainital-lake'), source: 'https://unsplash.com/photos/an-aerial-view-of-a-city-and-a-lake-Hs5wcNlvNik' },
  { ...unsplashPackagePhoto('pkg-sikkim-pelling', 'photo-1724600458551-7144f78ec0c0', 'Pelling Sky Walk and Buddhist pagoda in the Sikkim mountains', 'sikkim-pelling'), source: 'https://unsplash.com/photos/an-aerial-view-of-a-mountain-with-a-pagoda-on-top-I0wN-oUkHcc' },
  { ...unsplashPackagePhoto('pkg-taj-mahal', 'photo-1524492412937-b28074a5d7da', 'The Taj Mahal at sunrise in Agra', 'taj-mahal'), source: 'https://unsplash.com/photos/photo-of-taj-mahal-_WuPjE-MPHo' },
  { ...unsplashPackagePhoto('pkg-manali-wide', 'photo-1597167231350-d057a45dc868', 'A broad Himalayan mountain valley near Manali', 'manali-mountains'), source: 'https://unsplash.com/photos/Xpwj1j1HX34' },
] as const;

for (const image of INDIA_PACKAGE_PLACE_IMAGES) IMAGE_BY_SLUG.set(image.slug, image);

/** Pools deliberately share only geographically or itinerary-related photography. */
export const INDIA_PACKAGE_IMAGE_POOLS: Readonly<Record<string, readonly string[]>> = {
  'andaman-islands': ['andaman-islands', 'andaman-and-nicobar', 'pkg-andaman-beach', 'pkg-andaman-island'],
  darjeeling: ['darjeeling', 'pkg-darjeeling-hills', 'pkg-sikkim-pelling', 'sikkim', 'north-east-india'],
  goa: ['goa', 'pkg-goa-coast', 'pkg-goa-heritage'],
  'golden-triangle': ['golden-triangle', 'pkg-taj-mahal', 'pkg-jaipur-fort', 'pkg-jaipur-palace', 'pkg-jaipur-city', 'rajasthan'],
  'himachal-pradesh': ['himachal-pradesh', 'pkg-himachal-landscape', 'pkg-himachal-winter', 'pkg-manali-valley', 'shimla', 'shimla-and-manali'],
  kashmir: ['kashmir', 'jammu-and-kashmir'],
  kaziranga: ['kaziranga', 'pkg-kaziranga-wildlife', 'north-east-india'],
  kerala: ['kerala', 'pkg-kerala-backwaters', 'pkg-kerala-houseboat', 'munnar'],
  ladakh: ['ladakh', 'pkg-ladakh-pangong', 'pkg-ladakh-valley', 'pkg-ladakh-peaks', 'pkg-ladakh-road', 'spiti-valley'],
  manali: ['manali', 'pkg-manali-wide', 'pkg-manali-valley', 'pkg-manali-mountains', 'pkg-himachal-landscape', 'himachal-pradesh', 'shimla-and-manali'],
  meghalaya: ['meghalaya', 'north-east-india'],
  munnar: ['munnar', 'kerala'],
  nainital: ['nainital', 'pkg-nainital-aerial', 'pkg-nainital-hills', 'uttarakhand'],
  'north-east-india': ['north-east-india', 'meghalaya', 'sikkim', 'kaziranga'],
  ooty: ['ooty', 'munnar'],
  rajasthan: ['rajasthan', 'pkg-rajasthan-heritage', 'pkg-jaipur-fort', 'pkg-jaipur-palace', 'pkg-jaipur-city', 'pkg-udaipur-lake', 'golden-triangle'],
  shimla: ['shimla', 'himachal-pradesh', 'shimla-and-manali'],
  'shimla-and-manali': ['shimla-and-manali', 'shimla', 'manali'],
  sikkim: ['sikkim', 'pkg-sikkim-pelling', 'north-east-india', 'darjeeling'],
  'south-india': ['south-india', 'pkg-hampi-temples', 'tamil-nadu', 'karnataka', 'pkg-kerala-backwaters'],
  'spiti-valley': ['spiti-valley', 'ladakh', 'himachal-pradesh'],
  uttarakhand: ['uttarakhand', 'pkg-rishikesh', 'pkg-corbett-wildlife', 'pkg-nainital-aerial', 'pkg-nainital-hills', 'nainital', 'himachal-pradesh'],
};

const PLACE_RULES: ReadonlyArray<{ pattern: RegExp; pool: string }> = [
  { pattern: /radhanagar|havelock|neil island|port blair/i, pool: 'andaman-islands' },
  { pattern: /darjeeling|tiger hill|toy train|tea garden/i, pool: 'darjeeling' },
  { pattern: /taj mahal|agra|golden triangle/i, pool: 'golden-triangle' },
  { pattern: /jaipur|udaipur|jodhpur|jaisalmer|rajasthan/i, pool: 'rajasthan' },
  { pattern: /manali|solang|rohtang/i, pool: 'manali' },
  { pattern: /shimla|kufri/i, pool: 'shimla' },
  { pattern: /dal lake|srinagar|gulmarg|pahalgam|kashmir/i, pool: 'kashmir' },
  { pattern: /kaziranga|rhino/i, pool: 'kaziranga' },
  { pattern: /munnar|tea plantation/i, pool: 'munnar' },
  { pattern: /backwater|alleppey|alappuzha|kochi|kerala/i, pool: 'kerala' },
  { pattern: /ladakh|leh|pangong|nubra/i, pool: 'ladakh' },
  { pattern: /spiti|kaza|key monastery/i, pool: 'spiti-valley' },
  { pattern: /meghalaya|shillong|cherrapunji|nohkalikai/i, pool: 'meghalaya' },
  { pattern: /nainital|bhimtal/i, pool: 'nainital' },
  { pattern: /ooty|nilgiri/i, pool: 'ooty' },
  { pattern: /sikkim|gangtok|tsomgo|ravangla/i, pool: 'sikkim' },
  { pattern: /rishikesh|mussoorie|corbett|uttarakhand/i, pool: 'uttarakhand' },
  { pattern: /madurai|thanjavur|south india|meenakshi|brihadeeswara/i, pool: 'south-india' },
];

/** Exact landmark and trip-theme preferences; generic destination pools remain the fallback. */
const SPECIFIC_IMAGE_RULES: ReadonlyArray<{ pattern: RegExp; images: readonly string[] }> = [
  { pattern: /radhanagar|havelock|elephant beach/i, images: ['pkg-andaman-beach', 'andaman-islands'] },
  { pattern: /neil island|port blair|cellular jail/i, images: ['pkg-andaman-island', 'andaman-and-nicobar'] },
  { pattern: /alleppey|alappuzha|houseboat|backwater/i, images: ['pkg-kerala-houseboat', 'pkg-kerala-backwaters'] },
  { pattern: /munnar|tea (?:country|plantation|estate)/i, images: ['munnar', 'kerala'] },
  { pattern: /pangong/i, images: ['pkg-ladakh-pangong'] },
  { pattern: /nubra|khardung|magnetic hill|sham valley/i, images: ['pkg-ladakh-road', 'pkg-ladakh-valley'] },
  { pattern: /leh|hemis|thiksey/i, images: ['pkg-ladakh-valley', 'pkg-ladakh-peaks'] },
  { pattern: /spiti|kaza|key monastery|chandratal|tabo|dhankar/i, images: ['spiti-valley', 'pkg-ladakh-peaks'] },
  { pattern: /taj mahal|agra/i, images: ['pkg-taj-mahal', 'golden-triangle'] },
  { pattern: /jaipur|amber/i, images: ['pkg-jaipur-fort', 'pkg-jaipur-palace', 'pkg-jaipur-city'] },
  { pattern: /udaipur|pichola/i, images: ['pkg-udaipur-lake', 'rajasthan'] },
  { pattern: /jodhpur|jaisalmer/i, images: ['pkg-rajasthan-heritage', 'rajasthan'] },
  { pattern: /srinagar|dal lake/i, images: ['jammu-and-kashmir', 'kashmir'] },
  { pattern: /gulmarg|pahalgam|sonamarg/i, images: ['kashmir', 'jammu-and-kashmir'] },
  { pattern: /kaziranga|rhino|safari/i, images: ['pkg-kaziranga-wildlife', 'kaziranga'] },
  { pattern: /cherrapunji|nohkalikai|waterfall|dawki|mawlynnong|shillong/i, images: ['meghalaya', 'north-east-india'] },
  { pattern: /gangtok|tsomgo|nathula|pelling|ravangla/i, images: ['pkg-sikkim-pelling', 'sikkim'] },
  { pattern: /darjeeling|tiger hill|toy train|batasia|tea estate/i, images: ['pkg-darjeeling-hills', 'darjeeling'] },
  { pattern: /manali|solang|rohtang|atal tunnel|sissu|naggar/i, images: ['pkg-manali-wide', 'pkg-manali-mountains', 'pkg-manali-valley'] },
  { pattern: /shimla|kufri|jakhu|chail/i, images: ['shimla', 'himachal-pradesh'] },
  { pattern: /nainital|naini lake|bhimtal|snow view/i, images: ['pkg-nainital-aerial', 'pkg-nainital-hills'] },
  { pattern: /rishikesh|haridwar/i, images: ['pkg-rishikesh', 'uttarakhand'] },
  { pattern: /corbett/i, images: ['pkg-corbett-wildlife', 'uttarakhand'] },
  { pattern: /ooty|coonoor|nilgiri|doddabetta/i, images: ['ooty', 'munnar'] },
  { pattern: /hampi|heritage|fort|palace/i, images: ['pkg-hampi-temples', 'pkg-rajasthan-heritage'] },
  { pattern: /honeymoon|romantic/i, images: ['pkg-kerala-backwaters', 'pkg-udaipur-lake', 'pkg-andaman-beach'] },
  { pattern: /mountain|peaks|passes|escape/i, images: ['pkg-manali-wide', 'pkg-ladakh-peaks', 'pkg-himachal-landscape'] },
];

function stableHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function indiaPackageImages(row: IndiaPackageImageSeedRow): IndiaDestinationImage[] {
  const searchable = [row.title, row.destinationName, ...row.itinerary].join(' ');
  const poolName = PLACE_RULES.find((rule) => rule.pattern.test(searchable))?.pool ?? row.destinationSlug;
  const poolCandidates = (INDIA_PACKAGE_IMAGE_POOLS[poolName] ?? INDIA_PACKAGE_IMAGE_POOLS[row.destinationSlug] ?? [row.destinationSlug]);
  const heroPreferences = (SPECIFIC_IMAGE_RULES.find((rule) => rule.pattern.test(searchable))?.images ?? []).filter((slug) => poolCandidates.includes(slug));
  const preferredCandidates = heroPreferences
    .map((slug) => IMAGE_BY_SLUG.get(slug))
    .filter((image): image is IndiaDestinationImage => !!image);
  const fallbackCandidates = poolCandidates
    .map((slug) => IMAGE_BY_SLUG.get(slug))
    .filter((image): image is IndiaDestinationImage => !!image)
    .filter((image) => !preferredCandidates.some((candidate) => candidate.url === image.url));
  const candidates = preferredCandidates.length ? [...preferredCandidates, ...fallbackCandidates] : fallbackCandidates;
  if (!candidates.length) return [];
  const start = stableHash(row.slug) % candidates.length;
  const heroFirst = [...candidates.slice(start), ...candidates.slice(0, start)];
  const itineraryImages = row.itinerary.flatMap((text) => {
    const direct = SPECIFIC_IMAGE_RULES.find((rule) => rule.pattern.test(text))?.images ?? [];
    const placePool = PLACE_RULES.find((rule) => rule.pattern.test(text))?.pool;
    return [...direct, ...(placePool ? INDIA_PACKAGE_IMAGE_POOLS[placePool] ?? [] : [])].map((slug) => IMAGE_BY_SLUG.get(slug)).filter((image): image is IndiaDestinationImage => !!image);
  });
  return [...heroFirst, ...itineraryImages].filter((image, index, all) => all.findIndex((candidate) => candidate.url === image.url) === index);
}

export function indiaPackageImage(row: IndiaPackageImageSeedRow): IndiaDestinationImage | undefined {
  return indiaPackageImages(row)[0];
}

export interface IndiaPackageImageSeedStore {
  listPackages(): Promise<IndiaPackageImageSeedRow[]>;
  findMediaByKey(key: string): Promise<{ id: string } | null>;
  createMedia(image: IndiaDestinationImage): Promise<{ id: string }>;
  setImagesIfMissing(packageId: string, heroMediaId: string, galleryMediaIds: string[]): Promise<boolean>;
  publishChange(packageId: string, slug: string): Promise<void>;
}

export interface IndiaPackageImageSeedReport {
  total: number;
  mapped: number;
  preserved: number;
  planned: number;
  updated: number;
  missingMapping: string[];
  mediaCreated: number;
  mediaReused: number;
  byImage: Record<string, number>;
}

/** Dry-run by default. Conditional updates protect manual images from concurrent edits. */
export async function seedIndiaPackageImages(store: IndiaPackageImageSeedStore, apply = false): Promise<IndiaPackageImageSeedReport> {
  const rows = (await store.listPackages()).filter((row) => ['india', 'in', 'ind'].includes(row.destinationCountry.trim().toLowerCase()));
  const report: IndiaPackageImageSeedReport = { total: rows.length, mapped: 0, preserved: 0, planned: 0, updated: 0, missingMapping: [], mediaCreated: 0, mediaReused: 0, byImage: {} };
  const mediaIds = new Map<string, string>();

  for (const row of rows) {
    if (row.heroMediaId || row.hasGallery) {
      report.preserved++;
      continue;
    }
    const images = indiaPackageImages(row);
    const image = images[0];
    if (!image) {
      report.missingMapping.push(row.slug);
      continue;
    }
    report.mapped++;
    report.planned++;
    report.byImage[image.url] = (report.byImage[image.url] ?? 0) + 1;
    if (!apply) continue;

    const selectedMediaIds: string[] = [];
    for (const selectedImage of images) {
      let mediaId = mediaIds.get(selectedImage.url);
      if (!mediaId) {
        const existing = await store.findMediaByKey(selectedImage.url);
        if (existing) {
          mediaId = existing.id;
          report.mediaReused++;
        } else {
          mediaId = (await store.createMedia(selectedImage)).id;
          report.mediaCreated++;
        }
        mediaIds.set(selectedImage.url, mediaId);
      }
      selectedMediaIds.push(mediaId);
    }
    if (await store.setImagesIfMissing(row.id, selectedMediaIds[0], selectedMediaIds)) {
      report.updated++;
      await store.publishChange(row.id, row.slug);
    } else report.preserved++;
  }
  return report;
}
