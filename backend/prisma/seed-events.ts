/**
 * Seeds the Events section:  npm run db:seed:events  (dry run)  /  ... -- --apply
 *
 * Every event here is matched by slug, so running it again updates rather than duplicates. The cover photo is the
 * poster shipped with the web app (apps/customer-web/public/images/events/...), stored as a media row whose key is the
 * site path, so it works the same locally and in production.
 *
 * Gallery photos are cut from the event's own poster, so no third-party image is copied into the repo.
 * Gallery videos are stored as YouTube embeds, never as copied files; only links verified as belonging to the
 * official channel are listed here. More can be added from the admin portal's "Photos and videos" field.
 */
import { PrismaClient } from '@prisma/client';
import { config as loadEnv } from 'dotenv';
import { uuid7 } from '../src/common/ids/uuid7';

loadEnv();
const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');

interface SeedEvent {
  slug: string;
  title: string;
  tagline: string;
  summary: string;
  destinationSlug: string;
  venue: string;
  startDate: string;
  endDate: string;
  durationDays: number;
  durationNights: number;
  basePricePaise: number;
  priceNote: string;
  isInternational: boolean;
  seatsNote: string;
  tags: string[];
  inclusions: string[];
  exclusions: string[];
  featured: boolean;
  sortOrder: number;
  /** Site path of the poster shipped in the web app's public folder. */
  posterPath: string;
  posterAlt: string;
  /** Extra gallery photos, also shipped in the public folder. */
  photos: Array<{ path: string; alt: string; caption: string }>;
  /** Gallery videos, embedded from their original platform rather than copied. */
  videos: Array<{ url: string; caption: string }>;
  days: Array<{ title: string; description?: string }>;
}

const EVENTS: SeedEvent[] = [
  {
    slug: 'tomorrowland-thailand-2026-platinum',
    title: 'Tomorrowland Thailand 2026 - Platinum Package',
    tagline: 'More music. More magic.',
    summary:
      'Five days in Thailand built around three days of Tomorrowland. Your five-star stay, your airport and festival transfers and your festival access are arranged together, so the only thing left to book is the flight.',
    destinationSlug: 'thailand',
    venue: 'Thailand',
    startDate: '2026-12-10',
    endDate: '2026-12-14',
    durationDays: 5,
    durationNights: 4,
    // INR 2,49,999 per person.
    basePricePaise: 24_999_900,
    priceNote: 'per person (excluding flights), twin sharing basis',
    isInternational: true,
    seatsNote: 'Limited seats',
    tags: ['music', 'festival', 'international', 'events'],
    inclusions: [
      '4 nights in a 5-star luxury hotel',
      'Daily breakfast',
      '3-day Tomorrowland access',
      'Private catamaran welcome party',
      'Airport and festival transfers',
      'Travel assistance',
    ],
    exclusions: ['Flights', 'Visa fees', 'Personal expenses', 'Anything not listed under what is included'],
    featured: true,
    sortOrder: 0,
    posterPath: '/images/events/tomorrowland-thailand-2026.jpg',
    posterAlt: 'Tomorrowland Thailand 2026 Platinum Package poster: main stage, crowd and the festival dates',
    photos: [
      { path: '/images/events/tomorrowland-thailand-2026-stage.jpg', alt: 'The Tomorrowland main stage lit at dusk above the crowd', caption: 'The main stage' },
      { path: '/images/events/tomorrowland-thailand-2026-finale.jpg', alt: 'Fireworks over the Tomorrowland main stage on the final night', caption: 'Grand finale' },
      { path: '/images/events/tomorrowland-thailand-2026-catamaran.jpg', alt: 'Guests on a private catamaran at sunset', caption: 'Private catamaran welcome party' },
      { path: '/images/events/tomorrowland-thailand-2026-hotel.jpg', alt: 'A five-star hotel room with a sea view at dusk', caption: 'Your five-star stay' },
    ],
    // Checked against YouTube's oEmbed service: both are published by the official "Tomorrowland" channel.
    videos: [
      { url: 'https://www.youtube.com/watch?v=ryIz5jiT6Pc', caption: 'Tomorrowland Belgium 2025: official aftermovie' },
      { url: 'https://www.youtube.com/watch?v=1zcTFxuG-II', caption: 'Tomorrowland Winter 2025: official aftermovie' },
    ],
    days: [
      { title: 'Arrival and hotel check-in', description: 'Arrive in Thailand and settle into your five-star hotel, then join the private catamaran sunset welcome party.' },
      { title: 'Tomorrowland festival day 1' },
      { title: 'Tomorrowland festival day 2' },
      { title: 'Tomorrowland festival day 3 (grand finale)' },
      { title: 'Breakfast, check-out and departure', description: 'Breakfast, check out and your departure transfer to Bangkok airport.' },
    ],
  },
];

/** YouTube watch link -> the privacy-friendly embed the gallery renders in an iframe. */
const EMBED_MIME = 'video/x-embed';
function embedUrl(watchUrl: string): string {
  const id = /[?&]v=([\w-]{11})/.exec(watchUrl)?.[1] ?? /youtu\.be\/([\w-]{11})/.exec(watchUrl)?.[1];
  if (!id) throw new Error(`Not a YouTube link: ${watchUrl}`);
  return `https://www.youtube-nocookie.com/embed/${id}`;
}

/** One media row per video, keyed by its embed URL. The file stays on YouTube; we only store the link. */
async function videoMedia(watchUrl: string, alt: string): Promise<string> {
  const url = embedUrl(watchUrl);
  const existing = await prisma.media.findUnique({ where: { key: url } });
  if (existing) return existing.id;
  const id = uuid7();
  await prisma.media.create({
    data: { id, key: url, mime: EMBED_MIME, alt, status: 'READY', bucket: 'public', scanStatus: 'CLEAN', purpose: 'CATALOGUE', ownerType: 'STAFF', originalName: url },
  });
  return id;
}

/** One media row per poster, keyed by its site path so re-running points at the same row. */
async function posterMedia(path: string, alt: string, originalName: string): Promise<string> {
  const existing = await prisma.media.findUnique({ where: { key: path } });
  if (existing) return existing.id;
  const id = uuid7();
  await prisma.media.create({
    data: {
      id,
      key: path,
      mime: 'image/jpeg',
      alt,
      status: 'READY',
      bucket: 'public',
      scanStatus: 'CLEAN',
      purpose: 'CATALOGUE',
      ownerType: 'STAFF',
      originalName,
      variants: { widths: [500, 960, 1280, 1920].map((width) => ({ width, webp: path, avif: path })) },
    },
  });
  return id;
}

async function main(): Promise<void> {
  console.log(apply ? 'APPLYING changes.' : 'Dry run: nothing will be written. Pass --apply to write.');

  for (const e of EVENTS) {
    const destination = await prisma.destination.findUnique({ where: { slug: e.destinationSlug } });
    if (!destination) {
      console.log(`SKIP ${e.slug}: no destination "${e.destinationSlug}". Create it in the admin portal first.`);
      continue;
    }
    const existing = await prisma.event.findUnique({ where: { slug: e.slug } });
    console.log(`${existing ? 'UPDATE' : 'CREATE'} ${e.slug} -> ${e.title} (${e.startDate} to ${e.endDate}, INR ${e.basePricePaise / 100})`);
    if (!apply) continue;

    const heroMediaId = await posterMedia(e.posterPath, e.posterAlt, e.posterPath.split('/').pop() ?? 'poster.jpg');
    const gallery: Array<{ mediaId: string; caption: string }> = [];
    for (const photo of e.photos) {
      gallery.push({ mediaId: await posterMedia(photo.path, photo.alt, photo.path.split('/').pop() ?? 'photo.jpg'), caption: photo.caption });
    }
    for (const video of e.videos) {
      gallery.push({ mediaId: await videoMedia(video.url, video.caption), caption: video.caption });
    }
    // The poster is already the cover, so it is not repeated in the gallery.
    const data = {
      slug: e.slug,
      title: e.title,
      tagline: e.tagline,
      summary: e.summary,
      destinationId: destination.id,
      venue: e.venue,
      startDate: new Date(`${e.startDate}T00:00:00.000Z`),
      endDate: new Date(`${e.endDate}T00:00:00.000Z`),
      durationDays: e.durationDays,
      durationNights: e.durationNights,
      basePricePaise: e.basePricePaise,
      currency: 'INR',
      priceNote: e.priceNote,
      isInternational: e.isInternational,
      seatsNote: e.seatsNote,
      tags: e.tags,
      inclusions: e.inclusions,
      exclusions: e.exclusions,
      heroMediaId,
      gallery,
      featured: e.featured,
      sortOrder: e.sortOrder,
      status: 'PUBLISHED' as const,
      publishedAt: new Date(),
    };

    const row = existing
      ? await prisma.event.update({ where: { id: existing.id }, data })
      : await prisma.event.create({ data: { ...data, id: uuid7() } });

    await prisma.eventDay.deleteMany({ where: { eventId: row.id } });
    await prisma.eventDay.createMany({
      data: e.days.map((d, i) => ({ id: uuid7(), eventId: row.id, dayNumber: i + 1, title: d.title, description: d.description })),
    });
    console.log(`  saved with ${e.days.length} itinerary days, ${e.photos.length + 1} photos and ${e.videos.length} videos`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
