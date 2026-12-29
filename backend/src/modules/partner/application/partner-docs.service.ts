import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { VIRUS_SCANNER, VirusScanner } from '../../../common/files/virus-scanner';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { OBJECT_STORAGE, ObjectStorage } from '../../../common/storage/object-storage';
import { PartnerNotificationsService } from './partner-notifications.service';

export const DOC_KINDS = ['PAN', 'GST', 'BANK_PROOF', 'LICENCE', 'AGREEMENT', 'OTHER'] as const;
const MAX_BYTES = 3 * 1024 * 1024;
const MIME_EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg' };
// Magic numbers: the declared type must match the bytes, or a "pdf" upload could be anything.
const MAGIC: Record<string, number[]> = { 'application/pdf': [0x25, 0x50, 0x44, 0x46], 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/jpeg': [0xff, 0xd8, 0xff] };

/** KYC and agreement files. Private bucket only; staff and the owner reach them through short-lived signed links. */
@Injectable()
export class PartnerDocsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    private readonly audit: AuditService,
    @Inject(VIRUS_SCANNER) private readonly scanner: VirusScanner,
    private readonly bell: PartnerNotificationsService,
  ) {}

  /**
   * K22: where each KYC document stands. One row per kind, taken from its newest submission, so a rejected
   * document that was resubmitted shows the new review, not the old one.
   */
  async kycStatus(partnerId: string) {
    const rows = await this.prisma.partnerDocument.findMany({ where: { partnerId }, orderBy: { createdAt: 'desc' }, select: { id: true, kind: true, name: true, status: true, reviewNote: true, createdAt: true, reviewedAt: true } });
    return DOC_KINDS.map((kind) => {
      const all = rows.filter((r) => r.kind === kind);
      const latest = all[0];
      return {
        kind,
        status: latest?.status ?? 'NOT_SUBMITTED',
        documentId: latest?.id ?? null,
        name: latest?.name ?? null,
        rejectionReason: latest?.status === 'REJECTED' ? latest.reviewNote : null,
        submittedAt: latest?.createdAt ?? null,
        reviewedAt: latest?.reviewedAt ?? null,
        attempts: all.length,
        canSubmit: !latest || latest.status === 'REJECTED',
      };
    });
  }

  /**
   * K22: attach a file already uploaded through the media pipeline. A kind can be submitted again only after its
   * latest document was rejected; the older rows stay as history.
   */
  async submitKyc(partnerId: string, input: { kind: string; assetId: string }, actorId: string) {
    if (!(DOC_KINDS as readonly string[]).includes(input.kind)) throw new AppError('VALIDATION_FAILED', `kind must be one of ${DOC_KINDS.join(', ')}`);
    const media = await this.prisma.media.findFirst({ where: { id: input.assetId, ownerType: 'PARTNER', ownerId: partnerId, purpose: 'KYC_DOCUMENT' } });
    if (!media) throw new AppError('NOT_FOUND', 'That upload was not found. Upload the file again.');
    if (media.status !== 'READY') throw new AppError('VALIDATION_FAILED', media.status === 'PENDING' ? 'The file is still being checked. Try again in a moment.' : media.rejectReason ?? 'The file was rejected. Upload a clean copy.');
    if (await this.prisma.partnerDocument.findFirst({ where: { partnerId, mediaId: media.id }, select: { id: true } })) throw new AppError('CONFLICT', 'This file was already submitted');
    const latest = await this.prisma.partnerDocument.findFirst({ where: { partnerId, kind: input.kind }, orderBy: { createdAt: 'desc' } });
    if (latest?.status === 'PENDING') throw new AppError('CONFLICT', 'This document is already waiting for review');
    if (latest?.status === 'VERIFIED') throw new AppError('CONFLICT', 'This document is already verified');
    const row = await this.prisma.partnerDocument.create({
      data: { id: uuid7(), partnerId, kind: input.kind, name: (media.originalName ?? `${input.kind}.${media.mime.split('/')[1] ?? 'file'}`).slice(0, 120), mediaId: media.id, key: media.key, mime: media.mime, sizeBytes: media.sizeBytes ?? 0 },
    });
    await this.audit.record({ actorId, action: latest ? 'partner.kyc.resubmitted' : 'partner.kyc.submitted', entityType: 'partner_document', entityId: row.id, after: { partnerId, kind: input.kind, previous: latest?.id } });
    return { id: row.id, kind: row.kind, status: row.status, resubmission: !!latest };
  }

  list(partnerId: string) {
    return this.prisma.partnerDocument.findMany({ where: { partnerId }, orderBy: { createdAt: 'desc' }, select: { id: true, kind: true, name: true, mime: true, sizeBytes: true, status: true, reviewNote: true, createdAt: true } });
  }

  async upload(partnerId: string, input: { kind: string; name: string; mime: string; contentBase64: string }, actorId: string) {
    const ext = MIME_EXT[input.mime];
    if (!ext) throw new AppError('VALIDATION_FAILED', 'Upload a PDF, PNG or JPEG file');
    const body = Buffer.from(input.contentBase64, 'base64');
    if (body.length === 0) throw new AppError('VALIDATION_FAILED', 'The file is empty');
    if (body.length > MAX_BYTES) throw new AppError('VALIDATION_FAILED', 'The file is larger than 3 MB');
    const magic = MAGIC[input.mime]!;
    if (!magic.every((b, i) => body[i] === b)) throw new AppError('VALIDATION_FAILED', 'The file does not match its type');
    // Staff open these files: scan before anything is stored.
    const verdict = await this.scanner.scan(body);
    if (verdict.status === 'ERROR') throw new AppError('MEDIA_SCAN_UNAVAILABLE');
    if (verdict.status === 'INFECTED') {
      await this.audit.record({ actorId, action: 'partner.document.infected', entityType: 'partner', entityId: partnerId, after: { kind: input.kind, name: input.name.slice(0, 120), signature: verdict.signature } });
      throw new AppError('MEDIA_REJECTED', 'The file failed the virus scan. Upload a clean copy.');
    }
    const id = uuid7();
    const key = `partners/${partnerId}/${id}.${ext}`;
    await this.storage.put({ bucket: 'private', key, body, contentType: input.mime });
    const row = await this.prisma.partnerDocument.create({ data: { id, partnerId, kind: input.kind, name: input.name.slice(0, 120), key, mime: input.mime, sizeBytes: body.length } });
    return { id: row.id, kind: row.kind, name: row.name, status: row.status };
  }

  async remove(partnerId: string, id: string) {
    const doc = await this.prisma.partnerDocument.findFirst({ where: { id, partnerId } });
    if (!doc) throw new AppError('NOT_FOUND', 'Document not found');
    if (doc.status === 'VERIFIED') throw new AppError('CONFLICT', 'A verified document cannot be removed');
    await this.prisma.partnerDocument.delete({ where: { id } });
    await this.storage.delete({ bucket: 'private', key: doc.key });
  }

  async downloadUrl(id: string, scope: { partnerId?: string }) {
    const doc = await this.prisma.partnerDocument.findFirst({ where: { id, ...(scope.partnerId ? { partnerId: scope.partnerId } : {}) } });
    if (!doc) throw new AppError('NOT_FOUND', 'Document not found');
    return { url: await this.storage.presignGet({ bucket: 'private', key: doc.key, expiresSeconds: 300, downloadName: doc.name }), expiresInSeconds: 300 };
  }

  pending() {
    return this.prisma.partnerDocument.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: 200, include: { partner: { select: { displayName: true } } } });
  }

  async review(actor: AuthUser, id: string, verdict: 'VERIFIED' | 'REJECTED', note?: string) {
    if (verdict === 'REJECTED' && !note?.trim()) throw new AppError('VALIDATION_FAILED', 'Say why the document was rejected');
    const { count } = await this.prisma.partnerDocument.updateMany({ where: { id, status: 'PENDING' }, data: { status: verdict, reviewNote: note ?? null, reviewedAt: new Date(), reviewedBy: actor.sub } });
    if (count !== 1) throw new AppError('CONFLICT', 'This document was already reviewed');
    await this.audit.record({ actorId: actor.sub, action: `partner.document.${verdict.toLowerCase()}`, entityType: 'partner_document', entityId: id, after: { note } });
    const doc = await this.prisma.partnerDocument.findUniqueOrThrow({ where: { id } });
    await this.bell.notify(
      doc.partnerId,
      verdict === 'VERIFIED' ? { kind: 'kyc.verified', title: `${doc.kind} document verified`, link: '/account' } : { kind: 'kyc.rejected', title: `${doc.kind} document rejected`, body: note?.trim(), link: '/account' },
    );
    return doc;
  }
}
