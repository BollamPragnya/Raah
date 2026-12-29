import { HOME_PHOTOS, type HomePhotoKey } from '../../../testing/demo-home-photos';

export interface IndiaDestinationImage {
  slug: string;
  url: string;
  alt: string;
  title: string;
  author: string;
  license: string;
  licenseUrl: string;
  source: string;
  mime: 'image/jpeg';
}

function repositoryPhoto(slug: string, photoKey: HomePhotoKey, alt: string): IndiaDestinationImage {
  const photo = HOME_PHOTOS[photoKey];
  return { slug, url: photo.url, alt, title: photo.credit.title, author: photo.credit.author, license: photo.credit.license, licenseUrl: photo.credit.licenseUrl, source: photo.credit.source, mime: 'image/jpeg' };
}

function commonsPhoto(slug: string, filename: string, alt: string, author: string, license = 'CC0 1.0'): IndiaDestinationImage {
  const encoded = encodeURIComponent(filename).replace(/%2F/g, '/');
  return {
    slug,
    url: `https://commons.wikimedia.org/wiki/Special:Redirect/file/${encoded}?width=1920`,
    alt,
    title: filename,
    author,
    license,
    licenseUrl: license.startsWith('CC0') ? 'https://creativecommons.org/publicdomain/zero/1.0/' : license.includes('BY-SA 4.0') ? 'https://creativecommons.org/licenses/by-sa/4.0/' : 'https://creativecommons.org/licenses/by/4.0/',
    source: `https://commons.wikimedia.org/wiki/File:${encoded}`,
    mime: 'image/jpeg',
  };
}

function unsplashPhoto(slug: string, imageId: string, sourceId: string, alt: string, title: string, author: string): IndiaDestinationImage {
  return {
    slug,
    url: `https://images.unsplash.com/${imageId}?auto=format&fit=crop&q=82&w=1920`,
    alt,
    title,
    author,
    license: 'Unsplash License',
    licenseUrl: 'https://unsplash.com/license',
    source: `https://unsplash.com/photos/${sourceId}`,
    mime: 'image/jpeg',
  };
}

/**
 * Audited external photographs for the 30 published India destination slugs.
 * The source and licence stay beside every URL so future replacements remain reviewable.
 * Goa and Kerala are included for coverage checks, but the seed never replaces an existing hero.
 */
export const INDIA_DESTINATION_IMAGES: readonly IndiaDestinationImage[] = [
  unsplashPhoto('andaman-islands', 'photo-1586053226626-febc8817962f', 'brown-boat-on-beach-during-daytime-1X3YSIuqYeM', 'A tropical beach and blue water in the Andaman Islands', 'Brown boat on an Andaman beach', 'tatonomusic'),
  unsplashPhoto('darjeeling', 'photo-1677858741767-1776b8dcde52', 'a-lush-green-tea-field-under-a-blue-sky-OcYfD2ccy-U', 'Lush green tea gardens beneath a blue sky in Darjeeling', 'Lush Darjeeling tea garden', 'Soumya Banerjee'),
  { ...repositoryPhoto('goa', 'unsplash-goa', 'A sunny beach in Goa'), author: 'alexey turenkov', source: 'https://unsplash.com/photos/blue-body-of-water-under-sunny-sky-bWJiSZjIgTM' },
  commonsPhoto('golden-triangle', 'Taj-Mahal CC0.jpg', 'The Taj Mahal in Agra on India’s Golden Triangle', 'Simon Steinberger'),
  unsplashPhoto('himachal-pradesh', 'photo-1752138773421-dd9b4eec4ece', 'a-river-flows-through-a-lush-green-mountain-valley-bUAuL49tg6Y', 'A bright green Himalayan valley and river in Himachal Pradesh', 'Green mountain valley in Himachal Pradesh', 'milind bedwa'),
  commonsPhoto('india-cruises', 'Gateway-of-India.jpg', 'Gateway of India beside Mumbai harbour', 'Pixabay contributor'),
  commonsPhoto('kashmir', 'DalLake.jpeg', 'Dal Lake in Srinagar, Kashmir', 'Beboo1710'),
  commonsPhoto('kaziranga', 'The one-horned rhinoceros of Kaziranga National Park.jpg', 'One-horned rhinoceros in Kaziranga National Park', 'BhuyanBhaskar'),
  repositoryPhoto('kerala', 'houseboat', 'A traditional houseboat on the Kerala backwaters'),
  commonsPhoto('ladakh', 'Himalayas Ladakh.jpg', 'Snow-covered Himalayan peaks and rocky valley in Ladakh', 'Satalah'),
  commonsPhoto('manali', 'Manali pahad.jpg', 'Mountain scenery around Manali', 'Kamalkant0411'),
  repositoryPhoto('meghalaya', 'nohkalikai', 'Nohkalikai waterfall in Meghalaya'),
  commonsPhoto('munnar', 'Tea Fields Of Munnar, Kerala, India.jpg', 'Green tea fields across Munnar', 'Midhun Subhash'),
  commonsPhoto('nainital', 'Bheemtal lake IMG 2025 05 17 12 42 52.jpg', 'Bhimtal Lake in the Nainital district', 'Pushkar2016'),
  unsplashPhoto('north-east-india', 'photo-1744794491135-ff6057af8698', 'a-beautiful-waterfall-flows-amidst-lush-greenery-F_YiSnqLfCU', 'A clear waterfall surrounded by lush greenery in Meghalaya', 'Waterfall amid lush Meghalaya greenery', 'Ronit Kaushik'),
  commonsPhoto('ooty', 'Landscape of Ooty.jpg', 'Green terraced hills around Ooty', 'Netha Hussain'),
  unsplashPhoto('rajasthan', 'photo-1744386483168-19a698cce879', 'a-beautiful-indian-palace-is-seen-in-the-sunshine-CtKiST-2v2s', 'Sunlit Jag Niwas palace on Lake Pichola in Udaipur, Rajasthan', 'Sunlit palace on Lake Pichola', 'Laura Lezman'),
  commonsPhoto('shimla', 'View of Shimla.jpg', 'Shimla city and Christ Church in the Himalayas', 'SidduGhee'),
  commonsPhoto('shimla-and-manali', 'Himachal Pradesh India.jpg', 'A mountain valley in Himachal Pradesh between Shimla and Manali', 'Aashish Chindaliya'),
  commonsPhoto('sikkim', 'Buddha Statue in Ralong Monastery Sikkim.jpg', 'Buddha statue at Ralong Monastery in Sikkim', 'Photos Worldwide'),
  unsplashPhoto('south-india', 'photo-1752467143911-dc7607fb8d86', 'a-temple-tower-stands-tall-with-people-gathered-below-qWsDtzLjuA8', 'Brihadeeswara Temple tower in Thanjavur, South India', 'Brihadeeswara Temple in Thanjavur', 'Satish Dharmavarapu'),
  commonsPhoto('spiti-valley', 'Cold Desert of Spiti.jpg', 'The dramatic cold-desert mountains of Spiti Valley', 'Poojilsharma07'),
  commonsPhoto('uttarakhand', 'Munsiyari uttarakhand.jpg', 'Himalayan mountains at Munsiyari in Uttarakhand', 'Ifknin'),
  commonsPhoto('karnataka', 'Hampi 8, Karnataka 05.jpg', 'Historic Hampi in Karnataka', 'A.Murali'),
  commonsPhoto('maharashtra', 'Gatewayofindia.jpg', 'Gateway of India on Mumbai’s waterfront in Maharashtra', 'DarshanRane'),
  commonsPhoto('tamil-nadu', 'North Tower of Madurai Meenakshi Temple.jpg', 'North tower of Meenakshi Temple in Tamil Nadu', 'Sumathy1959'),
  unsplashPhoto('andhra-pradesh', 'photo-1717585163277-c071677f949c', 'a-view-of-a-mountain-range-with-a-road-in-the-foreground-s77VWJAIXsw', 'A wide green mountain valley and road in Araku, Andhra Pradesh', 'Araku Valley mountain landscape', 'Ebenezer Paul'),
  unsplashPhoto('jammu-and-kashmir', 'photo-1569852837213-00d97a707a83', 'two-boats-on-lake-jVzdGSciXD0', 'Traditional boats on Dal Lake in Srinagar, Jammu and Kashmir', 'Boats on Dal Lake', 'Suryaansh Maithani'),
  unsplashPhoto('andaman-and-nicobar', 'photo-1780552099725-b8887bb2cf54', 'aerial-view-of-tropical-beach-pier-and-turquoise-ocean-MxPhNyD4n5Y', 'An aerial tropical beach and turquoise ocean at Long Island in the Andaman and Nicobar Islands', 'Aerial Andaman and Nicobar beach', 'Nabil Naidu'),
  unsplashPhoto('gujarat', 'photo-1628265036737-eb481ccf95bd', 'white-sand-under-blue-sky-during-daytime-t9FrUnGogPY', 'The bright white Rann of Kutch beneath a blue sky in Gujarat', 'White Rann of Kutch', 'Krunal Lakhatariya'),
] as const;

const IMAGE_BY_SLUG = new Map(INDIA_DESTINATION_IMAGES.map((image) => [image.slug, image]));

export interface IndiaDestinationSeedRow {
  id: string;
  slug: string;
  name: string;
  country: string;
  heroMediaId: string | null;
}

export interface IndiaDestinationImageSeedStore {
  listDestinations(): Promise<IndiaDestinationSeedRow[]>;
  findMediaByKey(key: string): Promise<{ id: string } | null>;
  createMedia(image: IndiaDestinationImage): Promise<{ id: string }>;
  setHeroIfMissing(destinationId: string, mediaId: string): Promise<boolean>;
}

export interface IndiaDestinationImageSeedReport {
  total: number;
  mapped: number;
  preserved: number;
  missingMapping: string[];
  planned: number;
  updated: number;
  mediaCreated: number;
  mediaReused: number;
}

/** Dry-run by default. Conditional updates preserve manual media even during concurrent edits. */
export async function seedIndiaDestinationImages(store: IndiaDestinationImageSeedStore, apply = false): Promise<IndiaDestinationImageSeedReport> {
  const rows = (await store.listDestinations()).filter((row) => ['india', 'in', 'ind'].includes(row.country.trim().toLowerCase()));
  const report: IndiaDestinationImageSeedReport = { total: rows.length, mapped: 0, preserved: 0, missingMapping: [], planned: 0, updated: 0, mediaCreated: 0, mediaReused: 0 };
  const mediaIds = new Map<string, string>();

  for (const row of rows) {
    const image = IMAGE_BY_SLUG.get(row.slug);
    if (!image) {
      report.missingMapping.push(row.slug);
      continue;
    }
    report.mapped++;
    if (row.heroMediaId) {
      report.preserved++;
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
    else report.preserved++;
  }
  return report;
}
