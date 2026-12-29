import { execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import ffmpegPath from 'ffmpeg-static';

const run = promisify(execFile);

/** Background loops are short, silent and small, so a page shows them as fast as a photo. */
export const LOOP_SECONDS = 6;
/** Largest first: the smaller loop is cut from it. */
export const LOOP_HEIGHTS = [720, 480] as const;
/** Bumped when the encoding changes, so loops cut the old way can be found and cut again. */
export const LOOP_VERSION = 3;
/** How long the end of a loop blends into its start. */
const FADE_SECONDS = 0.6;

export interface VideoLoops {
  /** One silent MP4 per height (H.264, starts playing before it has fully downloaded). */
  loops: Array<{ height: number; body: Buffer }>;
  /** The first frame as a PNG, shown until the loop plays (and instead of it for reduced motion or Save-Data). */
  poster: Buffer;
}

/**
 * Cuts a short loop out of a video (from `startAt` seconds), in two sizes, plus a poster frame.
 * `input` is a file path, an https URL (downloaded first) or the file bytes.
 */
export async function makeVideoLoops(input: string | Buffer, startAt = 2): Promise<VideoLoops> {
  if (!ffmpegPath) throw new Error('ffmpeg is not available on this platform');
  const dir = await mkdtemp(join(tmpdir(), 'loops-'));
  try {
    let src = typeof input === 'string' ? input : join(dir, 'in');
    if (typeof input !== 'string') await writeFile(src, input);
    else if (/^https?:\/\//i.test(input)) {
      // The static ffmpeg build segfaults resolving host names on current Debian/Ubuntu images, so Node downloads
      // the clip and ffmpeg only ever reads a local file.
      const res = await fetch(input, { signal: AbortSignal.timeout(180_000) });
      if (!res.ok || !res.body) throw new Error(`could not download the video: HTTP ${res.status}`);
      src = join(dir, 'in');
      await pipeline(Readable.fromWeb(res.body as never), createWriteStream(src));
    }
    const loops: VideoLoops['loops'] = [];
    for (const height of LOOP_HEIGHTS) {
      const out = join(dir, `loop-${height}.mp4`);
      const first = height === LOOP_HEIGHTS[0];
      // The large loop: a light lift in colour and contrast (drone footage is usually shot flat), and the last moment
      // cross-faded into the first, so the loop repeats with no jump. The smaller loop is scaled from it as it is.
      const look = `scale=-2:${height}:flags=lanczos,eq=saturation=1.15:contrast=1.05,unsharp=5:5:0.4,format=yuv420p,settb=AVTB`;
      const seamless = `[0:v]${look},split[a][b];[a]trim=start=${FADE_SECONDS}:end=${FADE_SECONDS + LOOP_SECONDS},setpts=PTS-STARTPTS[m];[b]trim=end=${FADE_SECONDS},setpts=PTS-STARTPTS[h];[m][h]xfade=transition=fade:duration=${FADE_SECONDS}:offset=${LOOP_SECONDS - FADE_SECONDS},format=yuv420p[v]`;
      const encode = (filter: string[]) =>
        run(ffmpegPath!, [
          '-y', '-loglevel', 'error', '-ss', String(startAt), '-t', String(first ? LOOP_SECONDS + FADE_SECONDS : LOOP_SECONDS), '-i', src,
          '-an', ...filter,
          // the source's own frame rate (capped at 30): dropping frames to a lower rate is what makes motion judder
          '-fpsmax', '30', '-c:v', 'libx264', '-profile:v', 'high', '-preset', process.env.VIDEO_LOOP_PRESET || 'medium', '-g', '60',
          '-crf', first ? '22' : '24', '-maxrate', first ? '2800k' : '1200k', '-bufsize', first ? '5600k' : '2400k',
          '-movflags', '+faststart', out,
        ], { maxBuffer: 16 * 1024 * 1024, timeout: 240_000 });
      if (!first) await encode(['-vf', `scale=-2:${height}:flags=lanczos,format=yuv420p`]);
      else await encode(['-filter_complex', seamless, '-map', '[v]']).catch(() => encode(['-vf', look])); // odd sources: a plain cut
      loops.push({ height, body: await readFile(out) });
      // The large loop is now local: cut the smaller one from it instead of reading the source again.
      src = out;
      startAt = 0;
    }
    const poster = join(dir, 'poster.png');
    await run(ffmpegPath, ['-y', '-loglevel', 'error', '-i', join(dir, `loop-${LOOP_HEIGHTS[0]}.mp4`), '-frames:v', '1', poster], { timeout: 60_000 });
    return { loops, poster: await readFile(poster) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
