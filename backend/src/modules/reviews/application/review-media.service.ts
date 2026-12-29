import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { NotificationJob } from '../../../common/queue/jobs';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { OBJECT_STORAGE, ObjectStorage } from '../../../common/storage/object-storage';
import { EXT, MAX_MEDIA_PER_REVIEW, MEDIA_LIMITS, MediaKind, mediaIssue } from '../domain/media-rules';

const VIEW_SECONDS = 3600;

/**
 * Photos and reels on a review. Files stay in the private bucket; only approved media is ever shown, through
 * short-lived signed links, so a rejected or pending upload is never reachable by guessing a URL.
 */
@Injectable()
export class ReviewMediaService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    private readonly audit: AuditService,
    private readonly queues: QueueService,
  ) {}

  maxBytes(kind: MediaKind): number {
    return MEDIA_LIMITS[kind].maxBytes;
  }

  async upload(userId: string, reviewId: string, kind: MediaKind, mime: string, body: Buffer, caption?: string) {
    const review = await this.prisma.review.findUnique({ where: { id: reviewId } });
    if (!review || review.userId !== userId) throw new AppError('NOT_FOUND', 'Review not found');
    const issue = mediaIssue(kind, mime, body);
    if (issue) throw new AppError('VALIDATION_FAILED', issue);
    const open = await this.prisma.reviewMedia.count({ where: { reviewId, status: { in: ['PENDING', 'APPROVED'] } } });
    if (open >= MAX_MEDIA_PER_REVIEW) throw new AppError('CONFLICT', `A review can have at most ${MAX_MEDIA_PER_REVIEW} photos or reels`);
    const id = uuid7();
    const key = `reviews/${reviewId}/${id}.${EXT[mime]}`;
    await this.storage.put({ bucket: 'private', key, body, contentType: mime });
    const row = await this.prisma.reviewMedia.create({ data: { id, reviewId, kind, key, mime, sizeBytes: body.length, caption: caption?.slice(0, 140) } });
    return { id: row.id, kind: row.kind, status: row.status };
  }

  /** The author sees all of their own uploads and where each stands. */
  async mine(userId: string, reviewId: string) {
    const review = await this.prisma.review.findUnique({ where: { id: reviewId } });
    if (!review || review.userId !== userId) throw new AppError('NOT_FOUND', 'Review not found');
    const rows = await this.prisma.reviewMedia.findMany({ where: { reviewId }, orderBy: { createdAt: 'asc' } });
    return rows.map((r) => ({ id: r.id, kind: r.kind, status: r.status, caption: r.caption, reviewNote: r.status === 'REJECTED' ? r.reviewNote : null }));
  }

  async remove(userId: string, mediaId: string) {
    const m = await this.prisma.reviewMedia.findUnique({ where: { id: mediaId } });
    const review = m ? await this.prisma.review.findUnique({ where: { id: m.reviewId } }) : null;
    if (!m || !review || review.userId !== userId) throw new AppError('NOT_FOUND', 'Media not found');
    await this.prisma.reviewMedia.delete({ where: { id: mediaId } });
    await this.storage.delete({ bucket: 'private', key: m.key });
  }

  /** Approved media for a set of reviews, with fresh signed links. */
  async approvedFor(reviewIds: string[]): Promise<Map<string, Array<{ id: string; kind: string; url: string; caption: string | null }>>> {
    const out = new Map<string, Array<{ id: string; kind: string; url: string; caption: string | null }>>();
    if (reviewIds.length === 0) return out;
    const rows = await this.prisma.reviewMedia.findMany({ where: { reviewId: { in: reviewIds }, status: 'APPROVED' }, orderBy: { createdAt: 'asc' } });
    for (const r of rows) {
      const url = await this.storage.presignGet({ bucket: 'private', key: r.key, expiresSeconds: VIEW_SECONDS });
      out.set(r.reviewId, [...(out.get(r.reviewId) ?? []), { id: r.id, kind: r.kind, url, caption: r.caption }]);
    }
    return out;
  }

  // -- moderation ----------------------------------------------------------------------

  async queue(status = 'PENDING') {
    const rows = await this.prisma.reviewMedia.findMany({ where: { status }, orderBy: { createdAt: 'asc' }, take: 100 });
    const reviews = await this.prisma.review.findMany({ where: { id: { in: rows.map((r) => r.reviewId) } }, select: { id: true, rating: true, title: true, body: true, productType: true, productId: true } });
    const by = new Map(reviews.map((r) => [r.id, r]));
    return Promise.all(rows.map(async (r) => ({ ...r, review: by.get(r.reviewId) ?? null, previewUrl: await this.storage.presignGet({ bucket: 'private', key: r.key, expiresSeconds: 600 }) })));
  }

  async decide(actor: AuthUser, id: string, verdict: 'APPROVED' | 'REJECTED', note?: string) {
    if (verdict === 'REJECTED' && !note?.trim()) throw new AppError('VALIDATION_FAILED', 'Say why the upload was rejected');
    const m = await this.prisma.reviewMedia.findUnique({ where: { id } });
    if (!m) throw new AppError('NOT_FOUND', 'Media not found');
    const { count } = await this.prisma.reviewMedia.updateMany({ where: { id, status: 'PENDING' }, data: { status: verdict, reviewNote: note ?? null, reviewedBy: actor.sub, reviewedAt: new Date() } });
    if (count !== 1) throw new AppError('CONFLICT', 'This upload was already reviewed');
    await this.audit.record({ actorId: actor.sub, action: `reviews.media.${verdict.toLowerCase()}`, entityType: 'review_media', entityId: id, after: { note } });
    const review = await this.prisma.review.findUnique({ where: { id: m.reviewId } });
    if (review) {
      const job: NotificationJob = { kind: 'event', event: 'reviews.media_decision', userId: review.userId, data: { kind: m.kind === 'REEL' ? 'reel' : 'photo', outcome: verdict === 'APPROVED' ? 'is now live' : 'was not approved', note: note ?? '' } };
      await this.queues.add(QUEUES.NOTIFICATIONS, 'reviews.media_decision', job);
    }
    return this.prisma.reviewMedia.findUniqueOrThrow({ where: { id } });
  }
}
