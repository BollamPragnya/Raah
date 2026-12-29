import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Media } from '@prisma/client';
import sharp from 'sharp';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser, hasAnyRole, isStaff, RoleName } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { matchesDeclared, sniffType } from '../../../common/files/file-signature';
import { VIRUS_SCANNER, VirusScanner } from '../../../common/files/virus-scanner';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { OBJECT_STORAGE, ObjectStorage } from '../../../common/storage/object-storage';
import { checkRequest, describeTypes, isImage, maxBytesFor, POLICIES, Purpose, PURPOSES, safeFileName, storageKey } from '../domain/upload-policy';

/** Staff who may look after any uploaded file (open a partner's KYC document, fix alt text on a partner photo). */
const STAFF_REVIEWERS = ['ADMIN', 'OPS_MANAGER', 'CONTENT_EDITOR'] as const;

export interface Owner {
  type: 'STAFF' | 'PARTNER' | 'TENANT';
  id: string;
}

export interface AssetView {
  assetId: string;
  purpose: string;
  status: Media['status'];
  mime: string;
  /** Where the storefront can load it; null for private files and files that are not usable yet. */
  publicUrl: string | null;
  width: number | null;
  height: number | null;
  alt: string | null;
  sizeBytes: number | null;
  originalName: string | null;
  rejectReason: string | null;
}

/**
 * The one upload pipeline (K13, K14):
 *   1. presign: the rules for the purpose are checked and a short-lived, size-capped, type-locked upload form issued;
 *   2. the browser sends the file straight to storage;
 *   3. confirm: the file is read back, its real type checked from its bytes, scanned for viruses and measured; images
 *      get WebP/AVIF renditions in the background. A file that fails any check is deleted and marked REJECTED.
 */
@Injectable()
export class MediaPipelineService {
  private readonly logger = new Logger(MediaPipelineService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueService,
    private readonly audit: AuditService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(VIRUS_SCANNER) private readonly scanner: VirusScanner,
  ) {}

  /** Who is uploading, as the owner recorded on the file. Throws when this login may not upload for the purpose. */
  async ownerFor(actor: AuthUser, purpose: Purpose, tenantId?: string): Promise<Owner> {
    const policy = POLICIES[purpose];
    if (policy.uploader === 'tenant') {
      // The route is @TenantScoped, so tenantId is a business the caller holds an active membership in.
      if (actor.kind !== 'tenant' || !tenantId) throw new AppError('FORBIDDEN', 'Only a business account can upload these files');
      return { type: 'TENANT', id: tenantId };
    }
    if (policy.uploader === 'staff') {
      if (!isStaff(actor) || !hasAnyRole(actor, (policy.staffRoles ?? []) as readonly RoleName[])) throw new AppError('FORBIDDEN', 'Your role cannot upload files here');
      return { type: 'STAFF', id: actor.sub };
    }
    if (actor.kind !== 'partner') throw new AppError('FORBIDDEN', 'Only a partner account can upload these files');
    const link = await this.prisma.partnerUser.findUnique({ where: { userId: actor.sub }, include: { partner: { select: { status: true } } } });
    if (!link) throw new AppError('FORBIDDEN', 'No partner account is linked to this login');
    if (link.partner.status === 'SUSPENDED' || link.partner.status === 'REJECTED') throw new AppError('FORBIDDEN', `This partner account is ${link.partner.status.toLowerCase()}`);
    return { type: 'PARTNER', id: link.partnerId };
  }

  async presign(actor: AuthUser, input: { purpose: string; fileName?: string; contentType: string; sizeBytes: number; alt?: string }, tenantId?: string) {
    const purpose = this.purpose(input.purpose);
    const owner = await this.ownerFor(actor, purpose, tenantId);
    const check = checkRequest(purpose, input.contentType, input.sizeBytes);
    if (!check.ok) throw new AppError('MEDIA_REJECTED', check.reason);

    const policy = POLICIES[purpose];
    const id = uuid7();
    const key = storageKey(purpose, id, check.ext, owner.type === 'PARTNER' ? owner.id : undefined, new Date());
    await this.prisma.media.create({
      data: {
        id,
        key,
        mime: input.contentType,
        sizeBytes: input.sizeBytes,
        alt: input.alt?.trim() || undefined,
        uploadedBy: actor.sub,
        purpose,
        bucket: policy.bucket,
        ownerType: owner.type,
        ownerId: owner.id,
        originalName: safeFileName(input.fileName),
      },
    });
    const expiresSeconds = 600;
    const post = await this.storage.presignPost({ bucket: policy.bucket, key, contentType: input.contentType, maxBytes: check.maxBytes, expiresSeconds });
    return {
      assetId: id,
      uploadUrl: post.url,
      method: 'POST' as const,
      fields: post.fields,
      /** Where the file will be served from once confirmed (null for private files). */
      publicUrl: policy.bucket === 'public' ? this.storage.publicUrl(key) : null,
      maxBytes: check.maxBytes,
      expiresAt: new Date(Date.now() + expiresSeconds * 1000).toISOString(),
    };
  }

  /** Runs the checks on a landed upload. Idempotent: confirming a ready file returns it again. */
  async confirm(actor: AuthUser, assetId: string, tenantId?: string): Promise<AssetView> {
    const media = await this.mustManage(actor, assetId, tenantId);
    if (media.status === 'READY') return this.view(media);
    if (media.status === 'REJECTED' || media.status === 'FAILED') throw new AppError('MEDIA_REJECTED', media.rejectReason ?? 'This file was rejected; upload it again');

    const purpose = this.purpose(media.purpose);
    const policy = POLICIES[purpose];
    const bucket = policy.bucket;
    const head = await this.storage.head({ bucket, key: media.key });
    if (!head) throw new AppError('CONFLICT', 'We have not received the file yet. Finish the upload, then confirm it.');
    const maxBytes = maxBytesFor(policy, media.mime);
    if (head.size > maxBytes) return this.reject(actor, media, `The file is larger than ${Math.floor(maxBytes / 1024 / 1024)} MB`);

    const body = await this.storage.get({ bucket, key: media.key });
    if (!matchesDeclared(media.mime, sniffType(body.subarray(0, 64)))) {
      return this.reject(actor, media, `This is not really a ${(policy.types[media.mime] ?? 'supported').toUpperCase()} file. Use ${describeTypes(policy, media.mime)}.`);
    }

    const verdict = await this.scanner.scan(body);
    if (verdict.status === 'INFECTED') return this.reject(actor, media, 'The file failed the virus scan', 'INFECTED');
    if (verdict.status === 'ERROR') {
      this.logger.error(`scan failed for media ${media.id}: ${verdict.reason}`);
      await this.prisma.media.update({ where: { id: media.id }, data: { scanStatus: 'ERROR' } });
      throw new AppError('MEDIA_SCAN_UNAVAILABLE');
    }

    let width: number | null = null;
    let height: number | null = null;
    if (isImage(media.mime)) {
      try {
        const meta = await sharp(body).metadata();
        width = meta.width ?? null;
        height = meta.height ?? null;
      } catch {
        return this.reject(actor, media, 'The image is damaged and cannot be opened');
      }
      if (!width || !height) return this.reject(actor, media, 'The image is damaged and cannot be opened');
    }

    const ready = await this.prisma.media.update({
      where: { id: media.id },
      data: { status: 'READY', scanStatus: 'CLEAN', sizeBytes: head.size, width, height },
    });
    // Photos get resized renditions; videos get short silent loops and a poster frame (both in the media worker).
    if (policy.resize && (isImage(media.mime) || media.mime.startsWith('video/'))) {
      await this.queues.add(QUEUES.MEDIA, 'resize', { mediaId: media.id }, { jobId: `resize:${media.id}` });
    }
    await this.audit.record({ actorId: actor.sub, action: `media.${purpose.toLowerCase()}.upload`, entityType: 'media', entityId: media.id, after: { purpose, mime: media.mime, sizeBytes: head.size } });
    return this.view(ready);
  }

  async setAlt(actor: AuthUser, assetId: string, alt: string): Promise<AssetView> {
    const media = await this.mustManage(actor, assetId);
    const updated = await this.prisma.media.update({ where: { id: media.id }, data: { alt: alt.trim() || null } });
    return this.view(updated);
  }

  async get(actor: AuthUser, assetId: string): Promise<AssetView> {
    return this.view(await this.mustManage(actor, assetId));
  }

  /** A five-minute link to a private file (a KYC document), for its owner or our team. Every opening is audited. */
  async downloadUrl(actor: AuthUser, assetId: string): Promise<{ url: string; expiresInSeconds: number }> {
    const media = await this.mustManage(actor, assetId);
    if (media.status !== 'READY') throw new AppError('CONFLICT', 'This file is not available');
    if (media.bucket === 'public') return { url: this.storage.publicUrl(media.key), expiresInSeconds: 0 };
    const url = await this.storage.presignGet({ bucket: 'private', key: media.key, expiresSeconds: 300, downloadName: media.originalName ?? undefined });
    await this.audit.record({ actorId: actor.sub, action: 'media.private.open', entityType: 'media', entityId: media.id });
    return { url, expiresInSeconds: 300 };
  }

  /**
   * Which of these ids may a partner put on its products: its own READY photos. Returns the ids that are not allowed
   * (another partner's, a staff upload, unconfirmed or rejected), so callers can say exactly what is wrong.
   */
  async notUsableByPartner(partnerId: string, mediaIds: string[]): Promise<string[]> {
    const unique = [...new Set(mediaIds)];
    if (unique.length === 0) return [];
    const rows = await this.prisma.media.findMany({ where: { id: { in: unique } }, select: { id: true, ownerType: true, ownerId: true, status: true, purpose: true } });
    const ok = new Set(rows.filter((m) => m.ownerType === 'PARTNER' && m.ownerId === partnerId && m.status === 'READY' && m.purpose === 'PARTNER_PHOTO').map((m) => m.id));
    return unique.filter((id) => !ok.has(id));
  }

  view(m: Media): AssetView {
    return {
      assetId: m.id,
      purpose: m.purpose,
      status: m.status,
      mime: m.mime,
      publicUrl: m.bucket === 'public' && m.status === 'READY' ? (m.key.startsWith('https://') ? m.key : this.storage.publicUrl(m.key)) : null,
      width: m.width,
      height: m.height,
      alt: m.alt,
      sizeBytes: m.sizeBytes,
      originalName: m.originalName,
      rejectReason: m.rejectReason,
    };
  }

  // -- internals ---------------------------------------------------------------------------

  private purpose(value: string): Purpose {
    if (!(PURPOSES as readonly string[]).includes(value)) throw new AppError('VALIDATION_FAILED', `purpose must be one of ${PURPOSES.join(', ')}`);
    return value as Purpose;
  }

  /** The file, if this login uploaded it (or belongs to the partner that did), or is staff allowed to look after it. */
  private async mustManage(actor: AuthUser, assetId: string, tenantId?: string): Promise<Media> {
    const media = await this.prisma.media.findUnique({ where: { id: assetId } });
    if (!media) throw new AppError('NOT_FOUND', 'File not found');
    if (media.ownerType === 'TENANT') {
      if (actor.kind === 'tenant' && tenantId && media.ownerId === tenantId) return media;
      throw new AppError('NOT_FOUND', 'File not found');
    }
    if (isStaff(actor)) {
      const policy = POLICIES[media.purpose as Purpose];
      const roles = media.ownerType === 'PARTNER' ? STAFF_REVIEWERS : (policy?.staffRoles ?? STAFF_REVIEWERS);
      if (hasAnyRole(actor, roles as readonly RoleName[])) return media;
      throw new AppError('FORBIDDEN', 'Your role cannot manage this file');
    }
    if (actor.kind === 'partner' && media.ownerType === 'PARTNER') {
      const link = await this.prisma.partnerUser.findUnique({ where: { userId: actor.sub } });
      if (link?.partnerId === media.ownerId) return media;
    }
    // Same answer as a missing file: do not confirm that someone else's file exists.
    throw new AppError('NOT_FOUND', 'File not found');
  }

  private async reject(actor: AuthUser, media: Media, reason: string, scanStatus?: string): Promise<never> {
    await this.prisma.media.update({ where: { id: media.id }, data: { status: 'REJECTED', rejectReason: reason, ...(scanStatus ? { scanStatus } : {}) } });
    await this.storage.delete({ bucket: media.bucket as 'public' | 'private', key: media.key }).catch((e: Error) => this.logger.warn(`could not delete rejected upload ${media.key}: ${e.message}`));
    await this.audit.record({ actorId: actor.sub, action: 'media.reject', entityType: 'media', entityId: media.id, after: { reason } });
    throw new AppError('MEDIA_REJECTED', reason);
  }
}
