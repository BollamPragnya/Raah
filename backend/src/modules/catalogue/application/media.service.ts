import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { OBJECT_STORAGE, ObjectStorage } from '../../../common/storage/object-storage';
import { MediaPipelineService } from '../../media';
import { EMBED_MIME, resolveLink } from '../domain/media-link';

const isVideo = (mime: string): boolean => mime.startsWith('video/');

/** Root-relative storefront assets remain portable between local, staging and production hosts. */
export const resolvePublicMediaUrl = (key: string, storageUrl: (key: string) => string): string =>
  key.startsWith('/') || /^https?:\/\//u.test(key) ? key : storageUrl(key);

export interface MediaView {
  id: string;
  url: string;
  kind: 'image' | 'video';
  /** True for YouTube / Vimeo / Drive players, which must be shown in an iframe. */
  embed: boolean;
  mime: string;
  alt: string | null;
  width: number | null;
  height: number | null;
  /** Image renditions; for a video, renditions of its poster frame. */
  variants: Array<{ width: number; webp: string; avif: string }>;
  /** Short silent loops of a processed video, largest first (empty for photos and unprocessed videos). */
  loops: Array<{ height: number; url: string }>;
}

@Injectable()
export class MediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pipeline: MediaPipelineService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  /** Step 1: an upload slot for a catalogue photo or video; the browser POSTs the file straight to storage. */
  async requestUpload(actor: AuthUser, input: { contentType: string; sizeBytes: number; alt?: string; fileName?: string }) {
    const slot = await this.pipeline.presign(actor, { purpose: 'CATALOGUE', ...input });
    return { mediaId: slot.assetId, upload: { url: slot.uploadUrl, fields: slot.fields, key: slot.fields.key ?? '' } };
  }

  /** Step 2: the file landed; the pipeline checks it (type from its bytes, size, virus scan) and queues renditions. */
  async completeUpload(actor: AuthUser, mediaId: string) {
    const view = await this.pipeline.confirm(actor, mediaId);
    return { mediaId, status: view.status === 'READY' ? ('READY' as const) : ('PENDING' as const) };
  }

  /** Registers a pasted link (Drive, YouTube, Vimeo or a direct URL) as media; nothing is downloaded or stored. */
  async addLink(actor: AuthUser, input: { url: string; kind: 'image' | 'video'; alt?: string }): Promise<MediaView> {
    const link = resolveLink(input.url, input.kind);
    if (!link) throw new AppError('CAT_MEDIA_REJECTED', 'Paste a full https:// link to a photo or video');
    const existing = await this.prisma.media.findUnique({ where: { key: link.url } });
    const row =
      existing ??
      (await this.prisma.media.create({
        data: { id: uuid7(), key: link.url, mime: link.mime, alt: input.alt, status: 'READY', uploadedBy: actor.sub },
      }));
    if (!existing) await this.audit.record({ actorId: actor.sub, action: 'catalogue.media.link', entityType: 'media', entityId: row.id });
    return [...(await this.resolve([row.id])).values()][0]!;
  }

  /** Our storage keys become public URLs; photos hosted elsewhere (https links, e.g. demo photography) are used as they are. */
  private url(key: string): string {
    return resolvePublicMediaUrl(key, (value) => this.storage.publicUrl(value));
  }

  async resolve(ids: Array<string | null | undefined>): Promise<Map<string, MediaView>> {
    const unique = [...new Set(ids.filter((i): i is string => !!i))];
    if (unique.length === 0) return new Map();
    // Only files that passed the checks and live in the public bucket can be shown (never a private KYC document).
    const rows = await this.prisma.media.findMany({ where: { id: { in: unique }, bucket: 'public', status: { in: ['READY', 'PENDING'] } } });
    return new Map(
      rows.map((m) => {
        const stored = m.variants as { widths?: Array<{ width: number; webp: string; avif: string }>; videos?: Array<{ height: number; mp4: string }> } | null;
        const variants = (stored?.widths ?? []).map((v) => ({ width: v.width, webp: this.url(v.webp), avif: this.url(v.avif) }));
        const loops = (stored?.videos ?? []).map((v) => ({ height: v.height, url: this.url(v.mp4) })).sort((a, b) => b.height - a.height);
        return [
          m.id,
          { id: m.id, url: this.url(m.key), kind: isVideo(m.mime) ? 'video' : 'image', embed: m.mime === EMBED_MIME, mime: m.mime, alt: m.alt, width: m.width, height: m.height, variants, loops },
        ];
      }),
    );
  }
}
