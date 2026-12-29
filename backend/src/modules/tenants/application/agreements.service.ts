import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Prisma, TenantAgreement } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { VIRUS_SCANNER, VirusScanner } from '../../../common/files/virus-scanner';
import { matchesDeclared, sniffType } from '../../../common/files/file-signature';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { OBJECT_STORAGE, ObjectStorage } from '../../../common/storage/object-storage';
import { FranchiseService, SubscriptionsService, TermsService } from '../../tenant-finance';

export const AGREEMENT_KINDS = ['FRANCHISE', 'WHITE_LABEL', 'LEAD_BASED', 'GENERAL'] as const;
export type AgreementKind = (typeof AGREEMENT_KINDS)[number];
const MAX_BYTES = 5 * 1024 * 1024;

export interface UploadInput {
  kind: AgreementKind;
  name: string;
  summary?: string;
  fileName: string;
  contentBase64: string;
}

interface Stored {
  fileKey: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
}

const clean = (v: string | undefined, max: number, what: string, required = true): string | undefined => {
  const t = v?.trim();
  if (!t) {
    if (required) throw new AppError('VALIDATION_FAILED', `${what} is required`);
    return undefined;
  }
  if (t.length > max || /[<>]/.test(t)) throw new AppError('VALIDATION_FAILED', `${what} is up to ${max} characters, without < or >`);
  return t;
};

/** What a business sees of an agreement: never the storage key or the hashes of other people's files. */
const view = (a: TenantAgreement) => ({
  id: a.id, tenantId: a.tenantId, kind: a.kind, title: a.title, version: a.version, status: a.status, summary: a.summary, fileName: a.fileName, sizeBytes: a.sizeBytes,
  attachedAt: a.attachedAt, acceptedAt: a.acceptedAt, acceptedByName: a.acceptedByName, supersededAt: a.supersededAt, voidedAt: a.voidedAt, voidReason: a.voidReason, termsSnapshot: a.termsSnapshot,
});

/**
 * Agreement documents. Templates and agreements are immutable files in the PRIVATE bucket; nothing here ever produces a
 * public URL. A file is read only through an authenticated call that first checks who is asking, and every read, attach
 * and acceptance is written to the agreement history. Accepting records who, when, from where, the exact file hash and
 * the commercial terms in force; an accepted agreement can never be edited.
 */
@Injectable()
export class AgreementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(VIRUS_SCANNER) private readonly scanner: VirusScanner,
    private readonly franchise: FranchiseService,
    private readonly subs: SubscriptionsService,
    private readonly terms: TermsService,
  ) {}

  // -- files ------------------------------------------------------------------------------------------------

  /** Checks a PDF (real type, size, no virus) and writes it to the private bucket under a key nobody can guess. */
  private async store(folder: string, fileName: string, contentBase64: string): Promise<Stored> {
    const body = Buffer.from(contentBase64 ?? '', 'base64');
    if (body.length === 0) throw new AppError('VALIDATION_FAILED', 'The file is empty');
    if (body.length > MAX_BYTES) throw new AppError('VALIDATION_FAILED', 'The file is larger than 5 MB');
    if (!matchesDeclared('application/pdf', sniffType(body.subarray(0, 64)))) throw new AppError('VALIDATION_FAILED', 'Upload the agreement as a PDF file');
    const verdict = await this.scanner.scan(body);
    if (verdict.status === 'INFECTED') throw new AppError('VALIDATION_FAILED', 'The file was rejected by the virus scan');
    if (verdict.status === 'ERROR') throw new AppError('SERVICE_UNAVAILABLE', 'The file could not be checked right now. Try again in a moment.');
    const name = (clean(fileName, 120, 'The file name') ?? 'agreement.pdf').replace(/[^\w. \-()]/g, '_');
    const key = `agreements/${folder}/${uuid7()}.pdf`;
    await this.storage.put({ bucket: 'private', key, body, contentType: 'application/pdf' });
    return { fileKey: key, fileName: name.endsWith('.pdf') ? name : `${name}.pdf`, contentType: 'application/pdf', sizeBytes: body.length, sha256: createHash('sha256').update(body).digest('hex') };
  }

  private async event(tx: Tx | PrismaService, e: { tenantId?: string; agreementId?: string; templateId?: string; kind: string; actorId?: string; actorType: 'STAFF' | 'TENANT' | 'SYSTEM'; ip?: string; detail?: Record<string, unknown> }) {
    await tx.agreementEvent.create({ data: { id: uuid7(), tenantId: e.tenantId, agreementId: e.agreementId, templateId: e.templateId, kind: e.kind, actorId: e.actorId, actorType: e.actorType, ip: e.ip, detail: (e.detail ?? {}) as Prisma.InputJsonValue } });
  }

  // -- templates (staff) ------------------------------------------------------------------------------------

  listTemplates() {
    return this.prisma.agreementTemplate.findMany({ orderBy: [{ kind: 'asc' }, { name: 'asc' }, { version: 'desc' }], take: 300, select: { id: true, kind: true, name: true, version: true, status: true, summary: true, fileName: true, sizeBytes: true, createdAt: true, publishedAt: true, retiredAt: true } });
  }

  /** A new template, or the next version of an existing one (same kind and name). Starts as a draft. */
  async uploadTemplate(actor: AuthUser, i: UploadInput) {
    if (!(AGREEMENT_KINDS as readonly string[]).includes(i.kind)) throw new AppError('VALIDATION_FAILED', 'Choose the kind of agreement');
    const name = clean(i.name, 100, 'The name')!;
    const summary = clean(i.summary, 1000, 'The summary', false);
    const file = await this.store('templates', i.fileName, i.contentBase64);
    const row = await this.prisma.inTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`agreement-template:${i.kind}:${name}`}))`;
      const last = await tx.agreementTemplate.findFirst({ where: { kind: i.kind, name }, orderBy: { version: 'desc' }, select: { version: true } });
      const t = await tx.agreementTemplate.create({ data: { id: uuid7(), kind: i.kind, name, version: (last?.version ?? 0) + 1, summary, createdBy: actor.sub, ...file } });
      await this.event(tx, { templateId: t.id, kind: 'TEMPLATE_UPLOADED', actorId: actor.sub, actorType: 'STAFF', detail: { name, version: t.version, sha256: t.sha256 } });
      await this.audit.record({ actorId: actor.sub, action: 'agreement.template.upload', entityType: 'AgreementTemplate', entityId: t.id, after: { kind: i.kind, name, version: t.version } }, tx);
      return t;
    });
    return { id: row.id, kind: row.kind, name: row.name, version: row.version, status: row.status };
  }

  /** Publishing makes it attachable. Older published versions of the same name are retired (agreements already attached keep theirs). */
  async publishTemplate(actor: AuthUser, id: string) {
    return this.prisma.inTransaction(async (tx) => {
      const t = await tx.agreementTemplate.findUnique({ where: { id } });
      if (!t) throw new AppError('NOT_FOUND', 'Template not found');
      if (t.status !== 'DRAFT') throw new AppError('CONFLICT', 'Only a draft can be published');
      const now = new Date();
      await tx.agreementTemplate.updateMany({ where: { kind: t.kind, name: t.name, status: 'PUBLISHED' }, data: { status: 'RETIRED', retiredAt: now } });
      const after = await tx.agreementTemplate.update({ where: { id }, data: { status: 'PUBLISHED', publishedAt: now } });
      await this.event(tx, { templateId: id, kind: 'TEMPLATE_PUBLISHED', actorId: actor.sub, actorType: 'STAFF' });
      await this.audit.record({ actorId: actor.sub, action: 'agreement.template.publish', entityType: 'AgreementTemplate', entityId: id }, tx);
      return { id: after.id, status: after.status, version: after.version };
    });
  }

  async retireTemplate(actor: AuthUser, id: string) {
    const { count } = await this.prisma.agreementTemplate.updateMany({ where: { id, status: { in: ['DRAFT', 'PUBLISHED'] } }, data: { status: 'RETIRED', retiredAt: new Date() } });
    if (count !== 1) throw new AppError('NOT_FOUND', 'Template not found or already retired');
    await this.event(this.prisma, { templateId: id, kind: 'TEMPLATE_RETIRED', actorId: actor.sub, actorType: 'STAFF' });
    await this.audit.record({ actorId: actor.sub, action: 'agreement.template.retire', entityType: 'AgreementTemplate', entityId: id });
  }

  async templateFile(actor: AuthUser, id: string, ip?: string) {
    const t = await this.prisma.agreementTemplate.findUnique({ where: { id } });
    if (!t) throw new AppError('NOT_FOUND', 'Template not found');
    await this.event(this.prisma, { templateId: id, kind: 'TEMPLATE_DOWNLOADED', actorId: actor.sub, actorType: 'STAFF', ip });
    return { fileName: t.fileName, body: await this.storage.get({ bucket: 'private', key: t.fileKey }) };
  }

  // -- attaching to a business (staff) ----------------------------------------------------------------------

  /** Ask a business to accept an agreement: a published template, or a document written for this business alone. */
  async attach(actor: AuthUser, tenantId: string, i: { templateId?: string; upload?: { title: string; version: string; summary?: string; fileName: string; contentBase64: string } }) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { type: true } });
    if (!tenant || tenant.type === 'PLATFORM') throw new AppError('NOT_FOUND', 'Business not found');
    if (!i.templateId === !i.upload) throw new AppError('VALIDATION_FAILED', 'Choose a template, or upload an agreement for this business');
    const kind = tenant.type as AgreementKind;

    let doc: { title: string; version: string; summary?: string | null; file: Stored; templateId?: string };
    if (i.templateId) {
      const t = await this.prisma.agreementTemplate.findUnique({ where: { id: i.templateId } });
      if (!t || t.status !== 'PUBLISHED') throw new AppError('NOT_FOUND', 'Choose a published template');
      if (t.kind !== kind && t.kind !== 'GENERAL') throw new AppError('CONFLICT', `That template is for ${t.kind.toLowerCase().replace('_', '-')} businesses`);
      doc = { title: t.name, version: `v${t.version}`, summary: t.summary, file: { fileKey: t.fileKey, fileName: t.fileName, contentType: t.contentType, sizeBytes: t.sizeBytes, sha256: t.sha256 }, templateId: t.id };
    } else {
      const u = i.upload!;
      doc = { title: clean(u.title, 120, 'The title')!, version: clean(u.version, 30, 'The version')!, summary: clean(u.summary, 1000, 'The summary', false), file: await this.store(`tenants/${tenantId}`, u.fileName, u.contentBase64) };
    }
    return this.prisma.inTransaction(async (tx) => {
      // A newer request replaces one still waiting; one already accepted stays until the new one is accepted.
      const old = await tx.tenantAgreement.findFirst({ where: { tenantId, kind, status: 'PENDING' } });
      if (old) {
        await tx.tenantAgreement.update({ where: { id: old.id }, data: { status: 'VOID', voidedAt: new Date(), voidReason: 'Replaced by a newer agreement' } });
        await this.event(tx, { tenantId, agreementId: old.id, kind: 'VOIDED', actorId: actor.sub, actorType: 'STAFF', detail: { reason: 'replaced' } });
      }
      const a = await tx.tenantAgreement.create({ data: { id: uuid7(), tenantId, templateId: doc.templateId, kind, title: doc.title, version: doc.version, summary: doc.summary ?? null, attachedBy: actor.sub, ...doc.file } });
      await this.event(tx, { tenantId, agreementId: a.id, kind: 'ATTACHED', actorId: actor.sub, actorType: 'STAFF', detail: { title: a.title, version: a.version, sha256: a.sha256 } });
      await this.audit.record({ actorId: actor.sub, action: 'agreement.attach', entityType: 'Tenant', entityId: tenantId, after: { agreementId: a.id, title: a.title, version: a.version } }, tx);
      return view(a);
    });
  }

  async void(actor: AuthUser, agreementId: string, reason: string) {
    const r = clean(reason, 300, 'The reason')!;
    const a = await this.prisma.tenantAgreement.findUnique({ where: { id: agreementId } });
    if (!a) throw new AppError('NOT_FOUND', 'Agreement not found');
    if (a.status !== 'PENDING') throw new AppError('CONFLICT', 'Only an agreement still waiting for acceptance can be withdrawn');
    await this.prisma.inTransaction(async (tx) => {
      await tx.tenantAgreement.update({ where: { id: a.id }, data: { status: 'VOID', voidedAt: new Date(), voidReason: r } });
      await this.event(tx, { tenantId: a.tenantId, agreementId: a.id, kind: 'VOIDED', actorId: actor.sub, actorType: 'STAFF', detail: { reason: r } });
      await this.audit.record({ actorId: actor.sub, action: 'agreement.void', entityType: 'TenantAgreement', entityId: a.id, after: { reason: r } }, tx);
    });
  }

  // -- reading ----------------------------------------------------------------------------------------------

  async listFor(tenantId: string) {
    return (await this.prisma.tenantAgreement.findMany({ where: { tenantId }, orderBy: { attachedAt: 'desc' }, take: 100 })).map(view);
  }

  /** Acceptance history for one business: every attach, download, acceptance and withdrawal, newest first. */
  history(tenantId: string) {
    return this.prisma.agreementEvent.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, take: 200, select: { id: true, agreementId: true, kind: true, actorType: true, createdAt: true, detail: true } });
  }

  /** What the owner is asked to accept, shown on the invitation page and attached to the invitation email. */
  pendingForInvite(tenantId: string) {
    return this.prisma.tenantAgreement.findMany({ where: { tenantId, status: 'PENDING' }, orderBy: { attachedAt: 'asc' }, select: { id: true, title: true, version: true, summary: true, fileKey: true, fileName: true, contentType: true } });
  }

  /** The PDF of one agreement still waiting for this business, for the invited owner (who has no login yet). */
  async pendingFile(tenantId: string, agreementId: string): Promise<{ fileName: string; body: Buffer }> {
    const a = await this.prisma.tenantAgreement.findFirst({ where: { id: agreementId, tenantId, status: 'PENDING' } });
    if (!a) throw new AppError('NOT_FOUND', 'Agreement not found');
    return { fileName: a.fileName, body: await this.storage.get({ bucket: 'private', key: a.fileKey }) };
  }

  /** True when a business still has an agreement it has been asked to accept. Activation waits for it. */
  async hasPending(tenantId: string): Promise<boolean> {
    return (await this.prisma.tenantAgreement.count({ where: { tenantId, status: 'PENDING' } })) > 0;
  }

  /** Streams the bytes after checking ownership. `scope` is the caller's own business, or null for staff. */
  async file(agreementId: string, who: { scope: string | null; actorId: string; actorType: 'STAFF' | 'TENANT' }, ip?: string) {
    const a = await this.prisma.tenantAgreement.findFirst({ where: { id: agreementId, ...(who.scope ? { tenantId: who.scope } : {}) } });
    if (!a) throw new AppError('NOT_FOUND', 'Agreement not found'); // someone else's agreement looks exactly like a missing one
    const body = await this.storage.get({ bucket: 'private', key: a.fileKey });
    await this.event(this.prisma, { tenantId: a.tenantId, agreementId: a.id, kind: 'DOWNLOADED', actorId: who.actorId, actorType: who.actorType, ip });
    return { fileName: a.fileName, body };
  }

  // -- accepting (the business) -----------------------------------------------------------------------------

  /** The commercial terms in force today, as the business agrees to them. */
  private async snapshot(tenantId: string, type: string): Promise<Record<string, unknown>> {
    const terms = await this.terms.get(tenantId);
    const snap: Record<string, unknown> = { businessType: type, commissionBps: terms.commissionBps, serviceCommissionBps: terms.serviceCommissionBps, markupShareBps: terms.markupShareBps, maxMarkupBps: terms.maxMarkupBps, payoutDelayDays: terms.payoutDelayDays };
    const sub = (await this.subs.get(tenantId)).subscription;
    if (sub) snap.subscription = { plan: sub.plan.code, interval: sub.interval, pricePaise: sub.pricePaise, setupFeePaise: sub.setupFeePaise, waived: sub.waived };
    if (type === 'FRANCHISE') {
      const f = await this.franchise.get(tenantId);
      snap.franchise = { joiningFeePaise: f.profile.joiningFeePaise, joiningFeeRefundable: f.profile.joiningFeeRefundable, depositPaise: f.profile.depositPaise, depositRefundable: f.profile.depositRefundable, installments: f.installments.map((x) => ({ amountPaise: x.amountPaise, dueDate: x.dueDate })) };
    }
    return snap;
  }

  async accept(t: Pick<TenantContext, 'tenantId' | 'userId'>, agreementId: string, i: { typedName: string }, meta: { ip?: string; userAgent?: string }) {
    const typed = clean(i.typedName, 120, 'Your full name')!;
    const a0 = await this.prisma.tenantAgreement.findFirst({ where: { id: agreementId, tenantId: t.tenantId } });
    if (!a0) throw new AppError('NOT_FOUND', 'Agreement not found');
    if (a0.status !== 'PENDING') throw new AppError('CONFLICT', a0.status === 'ACCEPTED' ? 'This agreement has already been accepted' : 'This agreement can no longer be accepted');
    // The file must still be exactly the one on record, or the acceptance would not mean what it says.
    const bytes = await this.storage.get({ bucket: 'private', key: a0.fileKey });
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (hash !== a0.sha256) throw new AppError('CONFLICT', 'The stored document does not match its record. Contact AnytymFly.');
    const type = (await this.prisma.tenant.findUniqueOrThrow({ where: { id: t.tenantId }, select: { type: true } })).type;
    const snap = await this.snapshot(t.tenantId, type);

    return this.prisma.inTransaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM tenant_agreements WHERE id = ${agreementId}::uuid FOR UPDATE`;
      const a = await tx.tenantAgreement.findUniqueOrThrow({ where: { id: agreementId } });
      if (a.status !== 'PENDING') throw new AppError('CONFLICT', 'This agreement has already been dealt with');
      const now = new Date();
      await tx.tenantAgreement.updateMany({ where: { tenantId: t.tenantId, kind: a.kind, status: 'ACCEPTED' }, data: { status: 'SUPERSEDED', supersededAt: now } });
      const done = await tx.tenantAgreement.update({ where: { id: a.id }, data: { status: 'ACCEPTED', acceptedAt: now, acceptedBy: t.userId, acceptedByName: typed, acceptedIp: meta.ip?.slice(0, 64), acceptedUserAgent: meta.userAgent?.slice(0, 300), acceptedSha256: hash, termsSnapshot: snap as Prisma.InputJsonValue } });
      // The business-level record that activation checks.
      await tx.tenant.update({ where: { id: t.tenantId }, data: { agreementAcceptedAt: now, agreementVersion: `${a.title} ${a.version}`.slice(0, 80) } });
      await this.event(tx, { tenantId: t.tenantId, agreementId: a.id, kind: 'ACCEPTED', actorId: t.userId, actorType: 'TENANT', ip: meta.ip, detail: { title: a.title, version: a.version, sha256: hash, typedName: typed } });
      await this.audit.record({ actorId: t.userId, action: 'agreement.accept', entityType: 'Tenant', entityId: t.tenantId, after: { agreementId: a.id, title: a.title, version: a.version } }, tx);
      return view(done);
    });
  }
}
