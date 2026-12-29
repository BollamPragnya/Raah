import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import sharp from 'sharp';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { OBJECT_STORAGE, ObjectStorage } from '../../../common/storage/object-storage';
import { LOOP_VERSION, makeVideoLoops } from './video-loops';

export const RESIZE_WIDTHS = [320, 640, 1280, 1920] as const;

/**
 * Produces WebP + AVIF renditions of every uploaded image. (Alternative to
 * on-the-fly edge resizing: renditions are generated once and cached by the CDN.)
 * Uploaded videos become short silent loops (720p and 480p) plus a poster frame, so pages can show them as fast as photos.
 */
@Injectable()
export class MediaResizeProcessor implements OnApplicationBootstrap {
  private readonly logger = new Logger(MediaResizeProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.cfg.ENABLE_WORKERS) return;
    this.queues.worker<{ mediaId: string }>(QUEUES.MEDIA, (job) => this.process(job.data.mediaId), { concurrency: 2 });
  }

  async process(mediaId: string): Promise<void> {
    const media = await this.prisma.media.findUniqueOrThrow({ where: { id: mediaId } });
    // Private files (KYC) are never resized; rejected ones are gone.
    if (media.bucket !== 'public' || media.status === 'REJECTED') return;
    try {
      const original = await this.storage.get({ bucket: 'public', key: media.key });
      // Uploaded videos keep their original (key) for full playback; the loops and poster are added beside it.
      if (media.mime.startsWith('video/')) return await this.processVideo(media.id, media.key, original);
      const meta = await sharp(original).metadata();
      const baseKey = media.key.replace(/original\.\w+$/, '');
      const widths: Array<{ width: number; webp: string; avif: string }> = [];

      for (const width of RESIZE_WIDTHS) {
        if (meta.width && width > meta.width && width !== RESIZE_WIDTHS[0]) continue; // never upscale
        const pipeline = sharp(original).rotate().resize({ width, withoutEnlargement: true });
        const [webp, avif] = await Promise.all([
          pipeline.clone().webp({ quality: 78 }).toBuffer(),
          pipeline.clone().avif({ quality: 55 }).toBuffer(),
        ]);
        const webpKey = `${baseKey}${width}.webp`;
        const avifKey = `${baseKey}${width}.avif`;
        await Promise.all([
          this.storage.put({ bucket: 'public', key: webpKey, body: webp, contentType: 'image/webp' }),
          this.storage.put({ bucket: 'public', key: avifKey, body: avif, contentType: 'image/avif' }),
        ]);
        widths.push({ width, webp: webpKey, avif: avifKey });
      }
      await this.prisma.media.update({
        where: { id: mediaId },
        data: {
          status: 'READY',
          width: meta.width,
          height: meta.height,
          variants: { widths } as unknown as Prisma.InputJsonValue,
        },
      });
    } catch (err) {
      this.logger.error(`resize failed for ${mediaId}: ${(err as Error).message}`);
      // A file that passed the upload checks stays usable (the original is served); only an unchecked one is failed.
      if (media.status !== 'READY') await this.prisma.media.update({ where: { id: mediaId }, data: { status: 'FAILED' } });
      throw err;
    }
  }

  /** Loops and poster for an uploaded video (or for a clip given as a URL, e.g. demo data); the original stays as uploaded. */
  async processVideo(mediaId: string, key: string, source: Buffer | string): Promise<void> {
    const { loops, poster } = await makeVideoLoops(source);
    const baseKey = key.replace(/original\.\w+$/, '').replace(/[^/]+$/, (f) => (f.includes('.') ? '' : f));
    const videos: Array<{ height: number; mp4: string; bytes: number }> = [];
    for (const l of loops) {
      const k = `${baseKey}loop-${l.height}.mp4`;
      await this.storage.put({ bucket: 'public', key: k, body: l.body, contentType: 'video/mp4' });
      videos.push({ height: l.height, mp4: k, bytes: l.body.length });
    }
    const meta = await sharp(poster).metadata();
    const widths: Array<{ width: number; webp: string; avif: string }> = [];
    for (const width of [640, 1280]) {
      const p = sharp(poster).resize({ width, withoutEnlargement: true });
      const [webp, avif] = await Promise.all([p.clone().webp({ quality: 72 }).toBuffer(), p.clone().avif({ quality: 50 }).toBuffer()]);
      const webpKey = `${baseKey}poster-${width}.webp`;
      const avifKey = `${baseKey}poster-${width}.avif`;
      await Promise.all([
        this.storage.put({ bucket: 'public', key: webpKey, body: webp, contentType: 'image/webp' }),
        this.storage.put({ bucket: 'public', key: avifKey, body: avif, contentType: 'image/avif' }),
      ]);
      widths.push({ width, webp: webpKey, avif: avifKey });
    }
    await this.prisma.media.update({
      where: { id: mediaId },
      data: { status: 'READY', width: meta.width, height: meta.height, variants: { widths, videos, loopVersion: LOOP_VERSION } as unknown as Prisma.InputJsonValue },
    });
  }
}
