// Copies photos that the seeds link from other sites (Wikimedia Commons) into our S3 public bucket, then points the
// database at the copies, so the site serves every image from S3.
//   node scripts/migrate-external-images-to-s3.mjs --dry-run      count what would move, change nothing
//   node scripts/migrate-external-images-to-s3.mjs --limit=3      move only 3 images (a trial)
//   node scripts/migrate-external-images-to-s3.mjs                move everything
// Needs S3_BUCKET, AWS_REGION and AWS credentials in the environment (the same ones the API uses).
// Safe to stop and run again: an image is switched over only after all of its files are uploaded, and rows that already
// point at S3 are not touched. Originals stay on Wikimedia, which is also credited on the site's photo-credits page.
import 'dotenv/config';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { PrismaClient } from '@prisma/client';

const DRY = process.argv.includes('--dry-run');
const LIMIT = Number(process.argv.find((a) => a.startsWith('--limit='))?.split('=')[1]) || Infinity;
const CONCURRENCY = Number(process.env.IMPORT_CONCURRENCY) || 2; // Wikimedia rate-limits hard, so keep this low
const UA = 'AnytymflyImageImport/1.0 (+https://anytymfly.com; image import)';
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif' };

const bucket = process.env.S3_BUCKET;
const region = process.env.AWS_REGION;
if (!DRY && (!bucket || !region)) throw new Error('Set S3_BUCKET and AWS_REGION first.');
const s3 = DRY ? undefined : new S3Client({ region });
const prisma = new PrismaClient();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function download(url) {
  for (let attempt = 1; ; attempt++) {
    let res;
    try { res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(60_000) }); } catch { res = { ok: false, status: 0 }; }
    if (res.ok) return { body: Buffer.from(await res.arrayBuffer()), type: (res.headers.get('content-type') ?? '').split(';')[0].trim() };
    const retryable = res.status === 0 || res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= 5) throw new Error(`HTTP ${res.status} for ${url}`);
    await sleep(1500 * attempt * attempt);
  }
}

const put = (key, body, type) =>
  s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: type, CacheControl: 'public, max-age=31536000, immutable' }));

const isRemote = (u) => typeof u === 'string' && /^https?:\/\//i.test(u);

async function migrate(row) {
  const base = `media/imported/${row.id}/`;
  const uploaded = new Map(); // source URL -> S3 key, so a URL used twice is copied once
  const copy = async (url, name) => {
    if (!isRemote(url)) return url; // already one of our keys
    if (uploaded.has(url)) return uploaded.get(url);
    const { body, type } = await download(url);
    if (!type.startsWith('image/')) throw new Error(`not an image (${type || 'unknown type'}): ${url}`);
    const key = `${base}${name}.${EXT[type] ?? 'jpg'}`;
    await put(key, body, type);
    uploaded.set(url, key);
    return key;
  };

  const key = await copy(row.key, 'original');
  const stored = row.variants && typeof row.variants === 'object' ? row.variants : {};
  const widths = [];
  for (const w of Array.isArray(stored.widths) ? stored.widths : []) {
    widths.push({ ...w, webp: await copy(w.webp, `${w.width}-webp`), avif: await copy(w.avif, `${w.width}-avif`) });
  }
  const data = { key, ...(widths.length ? { variants: { ...stored, widths } } : {}) };
  await prisma.media.update({ where: { id: row.id }, data });
}

try {
  const rows = await prisma.media.findMany({
    where: { bucket: 'public', key: { startsWith: 'http' }, mime: { startsWith: 'image/' } },
    orderBy: { createdAt: 'asc' },
  });
  const todo = rows.slice(0, LIMIT);
  const files = new Set(todo.flatMap((r) => [r.key, ...((r.variants?.widths ?? []).flatMap((w) => [w.webp, w.avif]))].filter(isRemote)));
  console.log(`${rows.length} images link to other sites; ${todo.length} selected, ${files.size} files to copy${DRY ? ' (dry run, nothing changed)' : ''}.`);
  if (!DRY) {
    let done = 0, failed = 0;
    const queue = [...todo];
    await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        try { await migrate(row); done++; } catch (e) { failed++; console.error(`skipped ${row.id}: ${e.message}`); }
        if ((done + failed) % 25 === 0) console.log(`  ${done + failed}/${todo.length} (${failed} failed)`);
      }
    }));
    console.log(`Done: ${done} moved to s3://${bucket}/media/imported/, ${failed} failed (run again to retry those).`);
  }
} finally {
  await prisma.$disconnect();
}
