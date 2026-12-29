/**
 * Demo drone footage for the home page: every destination, trip, experience and place gets a short looping clip instead
 * of a photo. Each clip is cut once (two small silent loops and a poster frame, see media/infrastructure/video-loops.ts)
 * and reused on later starts. Runs in the background after the demo API is listening.
 */
import { uuid7 } from '../common/ids/uuid7';
import { OBJECT_STORAGE, type ObjectStorage } from '../common/storage/object-storage';
import { LOOP_VERSION, MediaResizeProcessor } from '../modules/media';
import { IndexerService } from '../modules/search';
import type { TestApp } from './app-harness';
import { COVER_VIDEOS, type DemoClip, HOME_VIDEOS, PLACE_VIDEOS } from './demo-home-videos';
import { HOME_PHOTOS } from './demo-home-photos';
import { DESTINATIONS } from './demo-seed-home';

type Highlight = { name: string; description?: string; mediaId?: string };

export async function seedHomeVideos(t: TestApp, log: (m: string) => void = console.log): Promise<void> {
  const prisma = t.prisma;
  const processor = t.app.get(MediaResizeProcessor);
  const storage = t.app.get<ObjectStorage>(OBJECT_STORAGE);

  // 1. One media row per clip (found again by its source link), processed into loops and a poster, four at a time (SEED_VIDEO_CONCURRENCY changes that, for small servers).
  const clipIds = new Map<string, string[]>();
  const jobs: Array<{ dest: string; c: DemoClip; i: number }> = [
    ...Object.entries(COVER_VIDEOS).map(([dest, c]) => ({ dest: `cover:${dest}`, c, i: 0 })),
    ...Object.entries(PLACE_VIDEOS).map(([name, c]) => ({ dest: `place:${name}`, c, i: 0 })),
    ...Object.entries(HOME_VIDEOS).flatMap(([dest, clips]) => clips.map((c, i) => ({ dest, c, i }))),
  ];
  const done = new Map<string, Array<string | undefined>>();
  let made = 0;
  // The same clip can be a cover, a place and a gallery clip: cut it once.
  const once = new Map<string, Promise<string | undefined>>();
  const work = async (job: (typeof jobs)[number]) => {
    const { dest, c, i } = job;
    const slot = done.get(dest) ?? [];
    done.set(dest, slot);
    if (!once.has(c.src)) once.set(c.src, cut(dest, c));
    slot[i] = await once.get(c.src);
  };
  const cut = async (dest: string, c: DemoClip): Promise<string | undefined> => {
    const found = await prisma.media.findFirst({ where: { originalName: c.src } });
    // Reuse a clip only when its loop file is still in storage (a cleared temp folder means cutting it again).
    const ready = found?.status === 'READY' && (found.variants as { loopVersion?: number } | null)?.loopVersion === LOOP_VERSION;
    if (found && ready && (await storage.head({ bucket: 'public', key: found.key }))) return found.id;
    const id = found?.id ?? uuid7();
    const key = `media/demo-videos/${id}/loop-720.mp4`;
    if (!found) {
      await prisma.media.create({ data: { id, key, mime: 'video/mp4', alt: c.alt, status: 'PENDING', bucket: 'public', scanStatus: 'CLEAN', purpose: 'CATALOGUE', ownerType: 'STAFF', originalName: c.src } });
    }
    try {
      await processor.processVideo(id, key, c.src);
      made += 1;
      log(`Home video ${made}: ${dest}, ${c.alt}`);
      return id;
    } catch (e) {
      log(`Home video skipped (${dest}, ${c.alt}): ${(e as Error).message}`);
      return undefined;
    }
  };
  const queue = [...jobs];
  await Promise.all(Array.from({ length: Math.max(1, Number(process.env.SEED_VIDEO_CONCURRENCY) || 4) }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await work(job);
  }));
  for (const [dest, ids] of done) {
    const ready = ids.filter((x): x is string => !!x);
    if (ready.length) clipIds.set(dest, ready);
  }
  if (clipIds.size === 0) return;
  const pick = (dest: string, i: number): string | undefined => {
    const ids = clipIds.get(dest);
    return ids?.length ? ids[i % ids.length] : undefined;
  };
  // A stop shows footage of that very place, or else the real photo of it; never another place's clip.
  const photoOf = new Map<string, string>();
  for (const d of DESTINATIONS)
    for (const pl of d.places) {
      const m = await prisma.media.findUnique({ where: { key: HOME_PHOTOS[pl.photo].url } });
      if (m) photoOf.set(pl.name, m.id);
    }
  const placeMedia = (name: string): string | undefined => clipIds.get(`place:${name}`)?.[0] ?? photoOf.get(name);
  const withClips = (highlights: unknown): Highlight[] | undefined =>
    Array.isArray(highlights) ? (highlights as Highlight[]).map((h) => ({ ...h, mediaId: placeMedia(h.name) ?? h.mediaId })) : undefined;
  const placeClips = (highlights: unknown): string[] =>
    Array.isArray(highlights) ? (highlights as Highlight[]).flatMap((h) => clipIds.get(`place:${h.name}`) ?? []) : [];

  // 2. Put them on the catalogue: covers, galleries and the places shown on the home page.
  let changed = 0;
  for (const d of await prisma.destination.findMany({ where: { deletedAt: null } })) {
    const hero = clipIds.get(`cover:${d.slug}`)?.[0] ?? pick(d.slug, 0);
    if (!hero) continue;
    const gallery = [...new Set([hero, ...placeClips(d.highlights), ...(clipIds.get(d.slug) ?? [])])];
    await prisma.destination.update({
      where: { id: d.id },
      data: { heroMediaId: hero, gallery: gallery.map((mediaId) => ({ mediaId })), highlights: withClips(d.highlights) ?? undefined },
    });
    changed += 1;
  }
  const packages = await prisma.package.findMany({ where: { deletedAt: null }, include: { destination: true }, orderBy: { createdAt: 'asc' } });
  const seen = new Map<string, number>();
  for (const p of packages) {
    const n = seen.get(p.destination.slug) ?? 0;
    seen.set(p.destination.slug, n + 1);
    const hero = pick(p.destination.slug, 1 + n);
    if (!hero) continue;
    await prisma.package.update({
      where: { id: p.id },
      data: { heroMediaId: hero, gallery: [...new Set([hero, ...placeClips(p.highlights), ...(clipIds.get(p.destination.slug) ?? [])])].map((mediaId) => ({ mediaId })), highlights: withClips(p.highlights) ?? undefined },
    });
    changed += 1;
  }
  const exps = await prisma.experience.findMany({ where: { deletedAt: null }, include: { destination: true }, orderBy: { createdAt: 'asc' } });
  for (const [k, e] of exps.entries()) {
    const hero = pick(e.destination.slug, 2 + k);
    if (!hero) continue;
    await prisma.experience.update({ where: { id: e.id }, data: { heroMediaId: hero } });
    changed += 1;
  }

  // 3. Credit the footage next to the photos.
  const page = await prisma.page.findUnique({ where: { slug: 'photo-credits' } });
  if (page && Array.isArray(page.blocks)) {
    // replace the footage list (heading and list) with the current clips
    const blocks = page.blocks as Array<{ type?: string; text?: string }>;
    const at = blocks.findIndex((b) => b.type === 'heading' && b.text === 'Drone footage');
    const keep = at >= 0 ? [...blocks.slice(0, at), ...blocks.slice(at + 2)] : blocks;
    const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const rows = [...new Map([...Object.values(COVER_VIDEOS), ...Object.values(PLACE_VIDEOS), ...Object.values(HOME_VIDEOS).flat()].map((c) => [c.src, c])).values()].map((c) => `<li><a href="${c.page}">${esc(c.alt)}</a> by ${esc(c.author)}, Pexels License</li>`).join('');
    await prisma.page.update({ where: { id: page.id }, data: { blocks: [...keep, { type: 'heading', text: 'Drone footage' }, { type: 'richText', html: `<ul>${rows}</ul>` }] } });
  }

  await t.app.get(IndexerService).reindexAll();
  log(`Home videos ready: ${[...clipIds.values()].flat().length} clips on ${changed} destinations, trips and experiences.`);
}
