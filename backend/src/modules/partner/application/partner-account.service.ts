import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { FieldCipher } from '../../../common/crypto/field-cipher';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { NotificationJob } from '../../../common/queue/jobs';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { IdentityAccounts } from '../../identity';
import { PartnerConfirmations } from '../../partner-lite';
import { MAX_COMMISSION_BPS } from '../domain/rules';
import { canAdminister, canWrite, normaliseRole, TeamRole } from '../domain/team';

export const AGREEMENT_VERSION = '2026-10';
const KYC_KINDS = ['PAN', 'GST', 'LICENCE'];

export interface RegisterInput {
  legalName: string;
  displayName: string;
  type: string;
  ownerName: string;
  email: string;
  phone?: string;
  password: string;
}

export interface PartnerCtx {
  partnerId: string;
  status: string;
  userId: string;
  role: TeamRole;
}

/** Partner accounts: sign-up, profile, bank details, agreement, and the admin decisions on them. */
@Injectable()
export class PartnerAccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: IdentityAccounts,
    private readonly confirmations: PartnerConfirmations,
    private readonly cipher: FieldCipher,
    private readonly audit: AuditService,
    private readonly queues: QueueService,
  ) {}

  // -- sign-up ------------------------------------------------------------------

  async register(input: RegisterInput) {
    const { id: userId } = await this.accounts.createPartnerLogin({ email: input.email, name: input.ownerName, password: input.password, phone: input.phone });
    const partnerId = uuid7();
    try {
      await this.prisma.partner.create({
        data: {
          id: partnerId,
          legalName: input.legalName.trim(),
          displayName: input.displayName.trim(),
          type: input.type,
          contactEmail: input.email.trim().toLowerCase(),
          contactPhone: input.phone,
          users: { create: { userId, role: 'OWNER' } },
        },
      });
    } catch (err) {
      // The login must not outlive a failed account row: nobody could ever use it or re-register the email.
      await this.accounts.setStatus(userId, 'SUSPENDED');
      throw err;
    }
    return { partnerId, status: 'PENDING' };
  }

  // -- who is calling -----------------------------------------------------------------

  /** The partner comes from the signed-in user, never from the request. `active` gates anything that changes what we sell. */
  async ctx(user: AuthUser, opts: { active?: boolean; write?: boolean; owner?: boolean } = {}): Promise<PartnerCtx> {
    const link = await this.prisma.partnerUser.findUnique({ where: { userId: user.sub }, include: { partner: { select: { status: true } } } });
    if (!link) throw new AppError('FORBIDDEN', 'No partner account is linked to this login');
    if (link.partner.status === 'SUSPENDED' || link.partner.status === 'REJECTED') throw new AppError('FORBIDDEN', `This partner account is ${link.partner.status.toLowerCase()}`);
    if (opts.active && link.partner.status !== 'ACTIVE') throw new AppError('FORBIDDEN', 'Your account is awaiting approval. You can complete your profile and documents meanwhile.');
    if (opts.owner && !canAdminister(link.role)) throw new AppError('FORBIDDEN', 'Only the account owner can do this');
    if (opts.write && !canWrite(link.role)) throw new AppError('FORBIDDEN', 'Your role can view this but not change it');
    return { partnerId: link.partnerId, status: link.partner.status, userId: user.sub, role: normaliseRole(link.role) };
  }

  // -- profile ------------------------------------------------------------------------

  async profile(partnerId: string) {
    const p = await this.prisma.partner.findUniqueOrThrow({ where: { id: partnerId }, include: { products: true, documents: { select: { kind: true, status: true } } } });
    const { bankAccountEnc: _enc, ...safe } = p;
    return { ...safe, bankAccountMasked: p.bankAccountLast4 ? `••••${p.bankAccountLast4}` : null, onboarding: this.onboarding(p) };
  }

  /** What is still missing before ops can approve the account. */
  onboarding(p: { agreedAt: Date | null; bankAccountLast4: string | null; documents: Array<{ kind: string; status: string }> }) {
    const steps = [
      { key: 'agreement', label: 'Accept the partner agreement', done: !!p.agreedAt },
      { key: 'bank', label: 'Add bank details for payouts', done: !!p.bankAccountLast4 },
      { key: 'kyc', label: 'Upload a PAN, GST or licence document', done: p.documents.some((d) => KYC_KINDS.includes(d.kind)) },
    ];
    return { steps, complete: steps.every((s) => s.done) };
  }

  async updateProfile(partnerId: string, patch: { displayName?: string; contactPhone?: string; whatsapp?: string; contactEmail?: string; destinationId?: string; gstin?: string; pan?: string }) {
    const row = await this.prisma.partner.update({ where: { id: partnerId }, data: patch });
    await this.confirmations.updatePartnerContacts(partnerId, { name: row.displayName, email: row.contactEmail, phone: row.contactPhone, whatsapp: row.whatsapp });
    return this.profile(partnerId);
  }

  async saveBank(partnerId: string, b: { holder: string; bankName: string; ifsc: string; accountNumber: string }) {
    const number = b.accountNumber.replace(/\s/g, '');
    if (!/^\d{9,18}$/.test(number)) throw new AppError('VALIDATION_FAILED', 'Account number must be 9 to 18 digits');
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(b.ifsc.toUpperCase())) throw new AppError('VALIDATION_FAILED', 'IFSC code is not valid');
    await this.prisma.partner.update({
      where: { id: partnerId },
      data: { bankHolder: b.holder.trim(), bankName: b.bankName.trim(), bankIfsc: b.ifsc.toUpperCase(), bankAccountLast4: number.slice(-4), bankAccountEnc: await this.cipher.encrypt(number) },
    });
    return this.profile(partnerId);
  }

  /** Typed-name consent, recorded with time and address. Re-accepting after a new version is allowed. */
  async acceptAgreement(partnerId: string, name: string, ip?: string) {
    const p = await this.prisma.partner.findUniqueOrThrow({ where: { id: partnerId } });
    if (name.trim().toLowerCase() !== p.legalName.trim().toLowerCase()) throw new AppError('VALIDATION_FAILED', 'Type your company\'s legal name exactly as registered to sign');
    await this.prisma.partner.update({ where: { id: partnerId }, data: { agreementVersion: AGREEMENT_VERSION, agreedAt: new Date(), agreedName: name.trim(), agreedIp: ip } });
    return this.profile(partnerId);
  }

  // -- admin -----------------------------------------------------------------------

  list(status?: string) {
    return this.prisma.partner.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: 'desc' },
      take: 300,
      select: { id: true, legalName: true, displayName: true, type: true, status: true, contactEmail: true, contactPhone: true, commissionBps: true, agreedAt: true, bankAccountLast4: true, createdAt: true, _count: { select: { products: true, documents: true } } },
    });
  }

  async detail(id: string) {
    const p = await this.prisma.partner.findUnique({ where: { id }, include: { products: true, documents: { orderBy: { createdAt: 'desc' } }, users: true } });
    if (!p) throw new AppError('NOT_FOUND', 'Partner not found');
    const { bankAccountEnc: _enc, ...safe } = p;
    return { ...safe, bankAccountMasked: p.bankAccountLast4 ? `••••${p.bankAccountLast4}` : null, onboarding: this.onboarding(p) };
  }

  async approve(actor: AuthUser, id: string, commissionBps?: number) {
    const p = await this.prisma.partner.findUnique({ where: { id }, include: { documents: true, users: true } });
    if (!p) throw new AppError('NOT_FOUND', 'Partner not found');
    if (p.status === 'ACTIVE') return this.detail(id);
    const ob = this.onboarding(p);
    if (!ob.complete) throw new AppError('CONFLICT', `Onboarding is incomplete: ${ob.steps.filter((s) => !s.done).map((s) => s.label).join('; ')}`);
    if (!p.documents.some((d) => KYC_KINDS.includes(d.kind) && d.status === 'VERIFIED')) throw new AppError('CONFLICT', 'Verify at least one KYC document first');
    const bps = commissionBps ?? p.commissionBps;
    if (bps < 0 || bps > MAX_COMMISSION_BPS) throw new AppError('VALIDATION_FAILED', 'Commission is out of range');
    await this.prisma.partner.update({ where: { id }, data: { status: 'ACTIVE', commissionBps: bps, approvedAt: new Date(), approvedBy: actor.sub, reviewNote: null } });
    await this.confirmations.setPartnerContactsActive(id, true);
    await this.audit.record({ actorId: actor.sub, action: 'partner.approve', entityType: 'partner', entityId: id, before: { status: p.status }, after: { status: 'ACTIVE', commissionBps: bps } });
    await this.mail(p.contactEmail, 'partner.approved', { name: p.displayName });
    return this.detail(id);
  }

  async reject(actor: AuthUser, id: string, note: string) {
    const p = await this.prisma.partner.findUnique({ where: { id } });
    if (!p) throw new AppError('NOT_FOUND', 'Partner not found');
    await this.prisma.partner.update({ where: { id }, data: { status: 'REJECTED', reviewNote: note } });
    await this.confirmations.setPartnerContactsActive(id, false);
    await this.audit.record({ actorId: actor.sub, action: 'partner.reject', entityType: 'partner', entityId: id, before: { status: p.status }, after: { status: 'REJECTED', note } });
    await this.mail(p.contactEmail, 'partner.rejected', { name: p.displayName, note });
    return this.detail(id);
  }

  async setSuspended(actor: AuthUser, id: string, suspended: boolean, reason?: string) {
    const p = await this.prisma.partner.findUnique({ where: { id }, include: { users: true } });
    if (!p) throw new AppError('NOT_FOUND', 'Partner not found');
    if (!suspended && p.status !== 'SUSPENDED') return this.detail(id);
    await this.prisma.partner.update({ where: { id }, data: { status: suspended ? 'SUSPENDED' : 'ACTIVE', reviewNote: suspended ? reason ?? null : null } });
    for (const u of p.users) await this.accounts.setStatus(u.userId, suspended ? 'SUSPENDED' : 'ACTIVE');
    await this.confirmations.setPartnerContactsActive(id, !suspended);
    await this.audit.record({ actorId: actor.sub, action: suspended ? 'partner.suspend' : 'partner.reinstate', entityType: 'partner', entityId: id, after: { reason } });
    return this.detail(id);
  }

  async setCommission(actor: AuthUser, id: string, bps: number) {
    if (!Number.isInteger(bps) || bps < 0 || bps > MAX_COMMISSION_BPS) throw new AppError('VALIDATION_FAILED', 'Commission is out of range');
    const before = await this.prisma.partner.findUniqueOrThrow({ where: { id } });
    await this.prisma.partner.update({ where: { id }, data: { commissionBps: bps } });
    await this.audit.record({ actorId: actor.sub, action: 'partner.commission', entityType: 'partner', entityId: id, before: { commissionBps: before.commissionBps }, after: { commissionBps: bps } });
    return this.detail(id);
  }

  /** Links a product the partner supplies. Without this link nothing about it reaches them. */
  async linkProduct(actor: AuthUser, partnerId: string, product: { productType: string; productId: string; commissionBps?: number }) {
    const p = await this.prisma.partner.findUnique({ where: { id: partnerId } });
    if (!p) throw new AppError('NOT_FOUND', 'Partner not found');
    await this.linkProductInternal(p, product, actor.sub);
    return this.detail(partnerId);
  }

  async linkProductInternal(p: { id: string; displayName: string; contactEmail: string; contactPhone: string | null; whatsapp: string | null; status: string }, product: { productType: string; productId: string; commissionBps?: number }, actorId: string, tx?: Prisma.TransactionClient) {
    const db = tx ?? this.prisma;
    const taken = await db.partnerProduct.findUnique({ where: { productType_productId: { productType: product.productType, productId: product.productId } } });
    if (taken && taken.partnerId !== p.id) throw new AppError('CONFLICT', 'Another partner already supplies this product');
    if (!taken) await db.partnerProduct.create({ data: { id: uuid7(), partnerId: p.id, productType: product.productType, productId: product.productId, commissionBps: product.commissionBps } });
    else if (product.commissionBps !== undefined) await db.partnerProduct.update({ where: { id: taken.id }, data: { commissionBps: product.commissionBps } });
    await this.confirmations.syncPartnerContact({ ...p, active: p.status === 'ACTIVE' }, product);
    await this.audit.record({ actorId, action: 'partner.product.link', entityType: 'partner', entityId: p.id, after: product });
  }

  async unlinkProduct(actor: AuthUser, partnerId: string, productId: string) {
    const row = await this.prisma.partnerProduct.findFirst({ where: { partnerId, productId } });
    if (!row) throw new AppError('NOT_FOUND', 'That product is not linked to this partner');
    await this.prisma.partnerProduct.delete({ where: { id: row.id } });
    await this.prisma.partnerContact.deleteMany({ where: { partnerId, productId } });
    await this.audit.record({ actorId: actor.sub, action: 'partner.product.unlink', entityType: 'partner', entityId: partnerId, before: row });
    return this.detail(partnerId);
  }

  // -- helpers ----------------------------------------------------------------------

  private async mail(to: string, templateKey: string, data: Record<string, unknown>): Promise<void> {
    const job: NotificationJob = { kind: 'direct', channel: 'EMAIL', to, templateKey, data, critical: true };
    await this.queues.add(QUEUES.NOTIFICATIONS, templateKey, job);
  }
}
