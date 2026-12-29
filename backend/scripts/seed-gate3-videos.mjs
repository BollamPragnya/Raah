// Videos for the home page's Gate 03 ("One place, many stops"): every stop of Japan, Kenya, Mauritius, New Zealand,
// Norway, South Africa, Turkey and the USA gets a short, silent, looping clip of that place instead of a drawn
// placeholder. The same clip shows wherever that stop appears (the destination page and its packages' "Places you
// will explore").
//
//   cd backend
//   npm run build                                   # once: this script reuses the API's video cutter and storage
//   node scripts/seed-gate3-videos.mjs              # dry run: lists what would change, writes nothing
//   node scripts/seed-gate3-videos.mjs --apply      # cut the clips, upload them and attach them to the stops
//   node scripts/seed-gate3-videos.mjs --apply --replace   # also replace stops that already have a photo or video
//
// In production, run it where the API's compiled code and settings already are, e.g. copy this one file into a running
// API container and run it there:
//   docker cp seed-gate3-videos.mjs <api-container>:/app/
//   docker exec -w /app <api-container> node seed-gate3-videos.mjs            # check the dry run first
//   docker exec -w /app <api-container> node seed-gate3-videos.mjs --apply
// It looks for the compiled API in ./dist of the folder it is run from. It takes about 15 minutes.
//
// Uses the same settings as the API (backend/.env, or AWS Secrets Manager via AWS_SECRETS_ID): DATABASE_URL, and S3
// (S3_BUCKET, AWS credentials) or the local storage folder in development. Needs internet access to videos.pexels.com.
// Safe to run again: clips already cut are reused, and stops that already show media are left alone (unless --replace).
//
// Page speed: nothing here adds weight to the first load. Each clip is cut into a 6-second silent loop (720p and 480p,
// H.264) plus a poster frame (WebP/AVIF). The page shows the poster first, fetches the loop only when Gate 03 is about
// to scroll into view, plays it only while on screen, and shows just the poster with Save-Data or reduced motion. The
// small stop thumbnails never download video. Only the start of each source file is downloaded (not the 4K original).
//
// Footage: Pexels (https://www.pexels.com/license/): free to use, no attribution required; each clip's page is kept
// in `page` below. Every clip was checked by eye to show the place it is attached to, except where the note says
// "representative".
import 'dotenv/config';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';

const require = createRequire(join(process.cwd(), 'package.json'));
const APPLY = process.argv.includes('--apply');
const REPLACE = process.argv.includes('--replace');
const CONCURRENCY = Math.max(1, Number(process.env.SEED_VIDEO_CONCURRENCY) || 3);
/** Enough of the source to cut a loop starting at 2 s, even from a high-bitrate 4K file. */
const HEAD_BYTES = 120 * 1024 * 1024;

/** Destination (matched by slug or name) -> its stops. A stop matches a place whose name contains any `match` word. */
const CLIPS = {
  japan: [
    { stop: 'Tokyo', match: ['tokyo'], id: 7082731, src: 'https://videos.pexels.com/video-files/7082731/7082731-uhd_3840_2160_30fps.mp4', alt: 'Tokyo from the air: the skyline and a stadium' },
    { stop: 'Mount Fuji & Hakone', match: ['fuji', 'hakone'], id: 6602528, src: 'https://videos.pexels.com/video-files/6602528/6602528-hd_1920_1080_30fps.mp4', alt: 'Mount Fuji over the lake at sunset' },
    { stop: 'Kyoto', match: ['kyoto'], id: 37541923, src: 'https://videos.pexels.com/video-files/37541923/15906929_3840_2160_30fps.mp4', alt: 'Kinkaku-ji, the Golden Pavilion, Kyoto' },
    { stop: 'Osaka', match: ['osaka'], id: 38495752, src: 'https://videos.pexels.com/video-files/38495752/16348311_3840_2160_24fps.mp4', alt: 'Dotonbori canal at night, Osaka' },
    { stop: 'Nara', match: ['nara'], id: 31387243, src: 'https://videos.pexels.com/video-files/31387243/13393346_1920_1080_30fps.mp4', alt: 'Deer resting in Nara Park' },
  ],
  kenya: [
    { stop: 'Nairobi', match: ['nairobi'], id: 30601090, src: 'https://videos.pexels.com/video-files/30601090/13102465_3840_2160_30fps.mp4', alt: 'A giraffe in Nairobi National Park with the city skyline behind' },
    { stop: 'Lake Nakuru', match: ['nakuru'], id: 4159893, src: 'https://videos.pexels.com/video-files/4159893/4159893-hd_1280_720_30fps.mp4', alt: 'Flamingos along a Rift Valley lake shore', note: 'representative' },
    { stop: 'Masai Mara', match: ['masai mara', 'maasai mara'], id: 14556448, src: 'https://videos.pexels.com/video-files/14556448/14556448-uhd_3838_2160_30fps.mp4', alt: 'Zebras grazing in the Masai Mara' },
    { stop: 'Amboseli', match: ['amboseli'], id: 7499056, src: 'https://videos.pexels.com/video-files/7499056/7499056-hd_1920_1080_30fps.mp4', alt: 'Elephants on the Amboseli grassland' },
  ],
  mauritius: [
    { stop: 'North Coast & Port Louis', match: ['north coast', 'port louis'], id: 9904135, src: 'https://videos.pexels.com/video-files/9904135/9904135-hd_1920_1080_30fps.mp4', alt: 'Fishing boats off the Mauritius coast', note: 'representative' },
    { stop: 'Chamarel & Black River', match: ['chamarel', 'black river'], id: 35379078, src: 'https://videos.pexels.com/video-files/35379078/14990019_4938_4320_30fps.mp4', alt: 'Le Morne Brabant, Black River district' },
    { stop: 'Ile aux Cerfs', match: ['ile aux cerfs', 'île aux cerfs'], id: 36238520, src: 'https://videos.pexels.com/video-files/36238520/15368420_2560_1440_30fps.mp4', alt: 'An east-coast lagoon of Mauritius from the air', note: 'representative' },
    { stop: 'Beach Leisure', match: ['beach leisure', 'beach'], id: 31057976, src: 'https://videos.pexels.com/video-files/31057976/13273010_3840_2160_30fps.mp4', alt: 'Boats off a Mauritius beach below Le Morne' },
  ],
  'new-zealand': [
    { stop: 'Auckland', match: ['auckland'], id: 30833643, src: 'https://videos.pexels.com/video-files/30833643/13185804_1920_1080_24fps.mp4', alt: 'Auckland skyline and the Sky Tower across the harbour' },
    { stop: 'Rotorua', match: ['rotorua'], id: 11104082, src: 'https://videos.pexels.com/video-files/11104082/11104082-hd_1920_1080_30fps.mp4', alt: 'A geyser erupting in Rotorua' },
    { stop: 'Queenstown', match: ['queenstown'], id: 2869681, src: 'https://videos.pexels.com/video-files/2869681/2869681-uhd_3840_2160_30fps.mp4', alt: 'Queenstown, Lake Wakatipu and the Remarkables from the air' },
    { stop: 'Milford Sound', match: ['milford'], id: 35834317, src: 'https://videos.pexels.com/video-files/35834317/15194905_4096_2160_30fps.mp4', alt: 'Mitre Peak, Milford Sound' },
  ],
  norway: [
    { stop: 'Oslo', match: ['oslo'], id: 26148020, src: 'https://videos.pexels.com/video-files/26148020/11933819_3840_2160_60fps.mp4', alt: 'The Oslo waterfront by the Opera House' },
    { stop: 'Flam & Fjord Cruise', match: ['flam', 'flåm', 'fjord'], id: 16419681, src: 'https://videos.pexels.com/video-files/16419681/16419681-uhd_3840_2160_24fps.mp4', alt: 'The Naeroyfjord near Gudvangen' },
    { stop: 'Bergen', match: ['bergen'], id: 30468748, src: 'https://videos.pexels.com/video-files/30468748/13056333_3840_2160_24fps.mp4', alt: 'Bergen harbour and the hills behind it' },
  ],
  'south-africa': [
    { stop: 'Cape Town City', match: ['cape town'], id: 26846271, src: 'https://videos.pexels.com/video-files/26846271/12021150_2560_1440_30fps.mp4', alt: "Cape Town below Lion's Head" },
    { stop: 'Cape Peninsula', match: ['cape peninsula', 'cape point', 'good hope'], id: 34232461, src: 'https://videos.pexels.com/video-files/34232461/14507856_3840_2160_30fps.mp4', alt: 'The Cape of Good Hope from the air' },
    { stop: 'Cape Winelands', match: ['winelands', 'stellenbosch', 'franschhoek'], id: 6922683, src: 'https://videos.pexels.com/video-files/6922683/6922683-uhd_3840_2160_25fps.mp4', alt: 'Vineyards below the mountains of the Cape Winelands' },
    { stop: 'Kruger Safari', match: ['kruger'], id: 30018137, src: 'https://videos.pexels.com/video-files/30018137/12879238_3840_2160_25fps.mp4', alt: 'Giraffes and zebras at a waterhole in Kruger National Park' },
  ],
  turkey: [
    { stop: 'Istanbul', match: ['istanbul'], id: 31822001, src: 'https://videos.pexels.com/video-files/31822001/13557499_3840_2160_60fps.mp4', alt: 'The Galata Bridge and the Golden Horn, Istanbul' },
    { stop: 'Cappadocia', match: ['cappadocia'], id: 35479716, src: 'https://videos.pexels.com/video-files/35479716/15030379_1920_1080_30fps.mp4', alt: 'Hot-air balloons over Cappadocia at sunrise' },
    { stop: 'Pamukkale', match: ['pamukkale'], id: 7038598, src: 'https://videos.pexels.com/video-files/7038598/7038598-uhd_4096_1974_30fps.mp4', alt: 'The travertine terraces of Pamukkale' },
    { stop: 'Antalya', match: ['antalya'], id: 38913798, src: 'https://videos.pexels.com/video-files/38913798/16548595_3840_2160_60fps.mp4', alt: 'Antalya bay and the Taurus Mountains' },
  ],
  usa: [
    { stop: 'New York', match: ['new york', 'manhattan'], id: 37493550, src: 'https://videos.pexels.com/video-files/37493550/15883978_3840_2160_30fps.mp4', alt: 'Lower Manhattan from the air, New York' },
    { stop: 'Las Vegas', match: ['las vegas'], id: 36446833, src: 'https://videos.pexels.com/video-files/36446833/15454901_2560_1440_60fps.mp4', alt: 'The Las Vegas Strip at night' },
    { stop: 'Los Angeles', match: ['los angeles', 'hollywood'], id: 11558361, src: 'https://videos.pexels.com/video-files/11558361/11558361-uhd_3840_2160_60fps.mp4', alt: 'The Hollywood Sign above Los Angeles' },
    { stop: 'San Francisco', match: ['san francisco', 'golden gate'], id: 36179618, src: 'https://videos.pexels.com/video-files/36179618/15342709_3840_2160_30fps.mp4', alt: 'The Golden Gate Bridge, San Francisco' },
  ],
};
const page = (id) => `https://www.pexels.com/video/${id}/`;

const norm = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const keyOf = (d) => Object.keys(CLIPS).find((k) => norm(k) === norm(d.slug) || norm(k) === norm(d.name) || (k === 'usa' && /united states/.test(norm(d.name))));
/** The clip for a place name: the first stop of that destination whose match word the name contains. */
const clipFor = (destKey, placeName) => CLIPS[destKey]?.find((c) => c.match.some((m) => ` ${norm(placeName)} `.includes(` ${norm(m)} `)));

function dist(path) {
  try {
    return require(join(process.cwd(), 'dist', path));
  } catch {
    throw new Error(`dist/${path}.js is missing: run this from the backend folder after "npm run build" (in a container, from /app)`);
  }
}

async function main() {
  const { loadSecrets } = dist('config/secrets.loader');
  await loadSecrets();
  const prisma = new PrismaClient();
  try {
    // 1. Which places would change.
    const destinations = (await prisma.destination.findMany({ where: { deletedAt: null }, select: { id: true, slug: true, name: true, highlights: true } }))
      .map((d) => ({ ...d, key: keyOf(d) }))
      .filter((d) => d.key);
    const packages = await prisma.package.findMany({ where: { deletedAt: null, destinationId: { in: destinations.map((d) => d.id) } }, select: { id: true, slug: true, destinationId: true, highlights: true } });
    const destKey = new Map(destinations.map((d) => [d.id, d.key]));
    const plan = [];
    const needed = new Map();
    const consider = (type, row, key) => {
      const highlights = Array.isArray(row.highlights) ? row.highlights : [];
      const hits = highlights.map((h) => ({ h, clip: h && typeof h === 'object' ? clipFor(key, h.name) : undefined })).filter((x) => x.clip && (REPLACE || !x.h.mediaId));
      if (!hits.length) return;
      plan.push({ type, row, key, hits });
      for (const { clip } of hits) needed.set(clip.src, clip);
    };
    for (const d of destinations) consider('destination', d, d.key);
    for (const p of packages) consider('package', p, destKey.get(p.destinationId));

    const missing = Object.keys(CLIPS).filter((k) => !destinations.some((d) => d.key === k));
    console.log(`Destinations found: ${destinations.map((d) => d.name).join(', ') || 'none'}${missing.length ? ` | not in this database: ${missing.join(', ')}` : ''}`);
    for (const p of plan) console.log(`  ${p.type} ${p.row.slug}: ${p.hits.map((x) => `${x.h.name} -> ${x.clip.stop}`).join('; ')}`);
    console.log(`${plan.reduce((n, p) => n + p.hits.length, 0)} places on ${plan.length} pages, ${needed.size} clips to prepare.`);
    if (!APPLY) {
      console.log('Dry run: nothing written. Run again with --apply to cut the clips and attach them.');
      return;
    }
    if (!needed.size) return;

    // 2. Cut each clip once (reused on later runs while its loop file is still in storage).
    const cfg = dist('config/app.config').loadConfig();
    const { usesLocalStorage } = dist('common/storage/storage.module');
    const storage = usesLocalStorage() ? new (dist('common/storage/local-object-storage').LocalObjectStorage)(cfg) : new (dist('common/storage/s3-object-storage').S3ObjectStorage)(cfg);
    const { makeVideoLoops, LOOP_VERSION, LOOP_SECONDS } = dist('modules/media/infrastructure/video-loops');
    const sharp = require('sharp');
    const ffmpeg = require('ffmpeg-static');
    /** Seconds of footage in a file (read from its header, so a partial download still reports the full length). */
    const durationOf = (file) =>
      new Promise((resolve) =>
        execFile(ffmpeg, ['-i', file], (_e, _out, err) => {
          const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(String(err));
          resolve(m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0);
        }),
      );
    const mediaOf = new Map();
    let made = 0;
    const cut = async (clip) => {
      const found = await prisma.media.findFirst({ where: { originalName: clip.src } });
      const ready = found?.status === 'READY' && found.variants?.loopVersion === LOOP_VERSION;
      if (found && ready && (await storage.head({ bucket: 'public', key: found.key }))) return found.id;
      const id = found?.id ?? randomUUID();
      const base = `media/gate3/${id}/`;
      if (!found) await prisma.media.create({ data: { id, key: `${base}loop-720.mp4`, mime: 'video/mp4', alt: clip.alt, status: 'PENDING', bucket: 'public', scanStatus: 'CLEAN', purpose: 'CATALOGUE', ownerType: 'STAFF', originalName: clip.src } });
      const res = await fetch(clip.src, { headers: { range: `bytes=0-${HEAD_BYTES - 1}` }, signal: AbortSignal.timeout(300_000) });
      if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
      const dir = await mkdtemp(join(tmpdir(), 'gate3-'));
      let cutResult;
      try {
        const file = join(dir, 'source.mp4');
        await writeFile(file, Buffer.from(await res.arrayBuffer()));
        // A seamless loop needs LOOP_SECONDS plus a short cross-fade; start at 2 s when the clip allows, earlier when it is short.
        const seconds = await durationOf(file);
        if (seconds < LOOP_SECONDS + 0.7) throw new Error(`the clip is only ${seconds.toFixed(1)} s long; pick one of at least ${LOOP_SECONDS + 1} s`);
        cutResult = await makeVideoLoops(file, Math.min(2, Math.max(0, seconds - LOOP_SECONDS - 0.7)));
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
      const { loops, poster } = cutResult;
      const videos = [];
      for (const l of loops) {
        const key = `${base}loop-${l.height}.mp4`;
        await storage.put({ bucket: 'public', key, body: l.body, contentType: 'video/mp4' });
        videos.push({ height: l.height, mp4: key, bytes: l.body.length });
      }
      const meta = await sharp(poster).metadata();
      const widths = [];
      for (const width of [640, 1280]) {
        const p = sharp(poster).resize({ width, withoutEnlargement: true });
        const [webp, avif] = await Promise.all([p.clone().webp({ quality: 72 }).toBuffer(), p.clone().avif({ quality: 50 }).toBuffer()]);
        const webpKey = `${base}poster-${width}.webp`;
        const avifKey = `${base}poster-${width}.avif`;
        await Promise.all([
          storage.put({ bucket: 'public', key: webpKey, body: webp, contentType: 'image/webp' }),
          storage.put({ bucket: 'public', key: avifKey, body: avif, contentType: 'image/avif' }),
        ]);
        widths.push({ width, webp: webpKey, avif: avifKey });
      }
      await prisma.media.update({ where: { id }, data: { status: 'READY', width: meta.width, height: meta.height, alt: clip.alt, variants: { widths, videos, loopVersion: LOOP_VERSION } } });
      made += 1;
      return id;
    };
    const queue = [...needed.values()];
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        for (let clip = queue.shift(); clip; clip = queue.shift()) {
          try {
            mediaOf.set(clip.src, await cut(clip));
            console.log(`  ready: ${clip.stop} (${clip.alt})`);
          } catch (e) {
            console.log(`  skipped: ${clip.stop}: ${e.message}`);
          }
        }
      }),
    );

    // 3. Attach them to the places, and refresh the cached pages (home, destination, package) and the search index.
    let places = 0;
    for (const p of plan) {
      const highlights = (Array.isArray(p.row.highlights) ? p.row.highlights : []).map((h) => {
        const clip = h && typeof h === 'object' ? clipFor(p.key, h.name) : undefined;
        const mediaId = clip && (REPLACE || !h.mediaId) ? mediaOf.get(clip.src) : undefined;
        if (!mediaId) return h;
        places += 1;
        return { ...h, mediaId };
      });
      await prisma.$transaction([
        p.type === 'destination' ? prisma.destination.update({ where: { id: p.row.id }, data: { highlights } }) : prisma.package.update({ where: { id: p.row.id }, data: { highlights } }),
        prisma.outboxEvent.create({ data: { id: randomUUID(), name: 'catalogue.published', aggregateType: p.type, aggregateId: p.row.id, payload: { entityType: p.type, entityId: p.row.id, slug: p.row.slug } } }),
      ]);
    }
    console.log(`Done: ${made} clips cut, ${places} places now show video. The home page picks them up within a minute.`);
    console.log(`Footage (Pexels License): ${[...needed.values()].map((c) => page(c.id)).join(' ')}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(`Gate 03 videos failed: ${e.message}`);
    process.exit(1);
  },
);
