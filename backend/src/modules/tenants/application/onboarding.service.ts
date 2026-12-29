import { randomBytes, randomInt } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Prisma, TenantApplication } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { sha256 } from '../../../common/crypto/hash';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { NotificationJob } from '../../../common/queue/jobs';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { IdentityAccounts } from '../../identity';
import { AgreementsService } from './agreements.service';
import { TenantsService } from './tenants.service';
import { ApplicationAction, NEEDS_NOTE, transition } from '../domain/application-workflow';
import { applicationRef, deriveSlug, isAvailableSlugShape, normaliseDomain } from '../domain/handles';

export const AGREEMENT_VERSION = 'v1';
const INVITE_TTL_DAYS = 7;

export interface ApplicationInput {
  businessName: string;
  type: 'FRANCHISE' | 'WHITE_LABEL' | 'LEAD_BASED';
  ownerName: string;
  email: string;
  phone: string;
  address: string;
  country: string;
  state: string;
  city: string;
  registrationNumber?: string;
  gstin?: string;
  requestedDomain?: string;
  requestedSubdomain?: string;
  description?: string;
}

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** What an applicant may see about their own application. No internal reviewer ids. */
const publicView = (a: TenantApplication) => ({ reference: a.reference, status: a.status, businessName: a.businessName, type: a.type, reviewNote: a.status === 'SUBMITTED' ? null : a.reviewNote, updatedAt: a.updatedAt });

/**
 * Partner (franchise / white-label) onboarding:
 * submit -> review -> approve | reject | request changes -> provision (tenant + owner + invite) -> owner accepts the
 * agreement -> staff activate. A tenant is never ACTIVE before the agreement is on record.
 */
@Injectable()
export class OnboardingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly accounts: IdentityAccounts,
    private readonly tenants: TenantsService,
    private readonly agreements: AgreementsService,
    private readonly queues: QueueService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  // -- applicant (public) ----------------------------------------------------------------------------------

  async submit(raw: ApplicationInput) {
    const input = this.clean(raw);
    for (let attempt = 0; ; attempt++) {
      try {
        const app = await this.prisma.tenantApplication.create({
          data: { id: uuid7(), reference: applicationRef(randomInt), ...input, events: { create: { id: uuid7(), action: 'submitted' } } },
        });
        await this.mail(app.email, 'tenant.application_received', { name: app.ownerName, reference: app.reference, type: app.type === 'FRANCHISE' ? 'franchise partner' : 'white-label partner' });
        return publicView(app);
      } catch (err) {
        const target = JSON.stringify((err as { meta?: unknown }).meta ?? '');
        if ((err as { code?: string }).code !== 'P2002') throw err;
        if (target.includes('reference') && attempt < 3) continue;
        throw new AppError('CONFLICT', 'There is already an open application for this email address');
      }
    }
  }

  /** Needs reference AND email: the reference alone is not enough to read someone's application. */
  async status(reference: string, email: string) {
    return publicView(await this.owned(reference, email));
  }

  async resubmit(reference: string, raw: ApplicationInput) {
    const app = await this.owned(reference, raw.email);
    if (!transition(app.status, 'resubmit')) throw new AppError('CONFLICT', 'This application is not waiting for changes');
    const data = this.clean({ ...raw, email: app.email });
    const updated = await this.prisma.tenantApplication.update({
      where: { id: app.id },
      data: { ...data, status: 'SUBMITTED', events: { create: { id: uuid7(), action: 'resubmitted' } } },
    });
    return publicView(updated);
  }

  // -- platform staff --------------------------------------------------------------------------------------

  list(filter: { status?: string }) {
    return this.prisma.tenantApplication.findMany({ where: { status: filter.status as never }, orderBy: { createdAt: 'desc' }, take: 200 });
  }

  async get(id: string) {
    const app = await this.prisma.tenantApplication.findUnique({ where: { id }, include: { events: { orderBy: { createdAt: 'asc' } } } });
    if (!app) throw new AppError('NOT_FOUND', 'Application not found');
    return app;
  }

  requestChanges(actor: AuthUser, id: string, note: string) {
    return this.decide(actor, id, 'request_changes', note);
  }
  reject(actor: AuthUser, id: string, note: string) {
    return this.decide(actor, id, 'reject', note);
  }
  approve(actor: AuthUser, id: string, note?: string) {
    return this.decide(actor, id, 'approve', note);
  }

  private async decide(actor: AuthUser, id: string, action: ApplicationAction, note?: string) {
    const app = await this.get(id);
    const next = transition(app.status, action);
    if (!next) throw new AppError('CONFLICT', `Cannot ${action.replace('_', ' ')} an application that is ${app.status.toLowerCase().replace('_', ' ')}`);
    if (NEEDS_NOTE.includes(action) && !note?.trim()) throw new AppError('VALIDATION_FAILED', 'A note for the applicant is required');
    // Compare-and-set on the status we read, so two reviewers cannot both decide.
    const { count } = await this.prisma.tenantApplication.updateMany({
      where: { id, status: app.status },
      data: { status: next, reviewNote: note?.trim() ?? null, reviewedBy: actor.sub, reviewedAt: new Date() },
    });
    if (count !== 1) throw new AppError('CONFLICT', 'Someone else just updated this application');
    await this.prisma.tenantApplicationEvent.create({ data: { id: uuid7(), applicationId: id, actorId: actor.sub, action, note: note?.trim() } });
    await this.audit.record({ actorId: actor.sub, action: `tenant.application.${action}`, entityType: 'TenantApplication', entityId: id, before: { status: app.status }, after: { status: next } });
    const key = { request_changes: 'tenant.application_changes', reject: 'tenant.application_rejected', approve: 'tenant.application_approved' }[action as 'request_changes' | 'reject' | 'approve'];
    if (key) await this.mail(app.email, key, { name: app.ownerName, reference: app.reference, note: note?.trim() ?? '' });
    return this.get(id);
  }

  /** Approved application -> PENDING tenant + owner account + invitation. The tenant stays PENDING until the agreement. */
  async provision(actor: AuthUser, id: string, opts: { slug?: string } = {}) {
    const app = await this.get(id);
    if (!transition(app.status, 'provision')) throw new AppError('CONFLICT', 'Only an approved application can be provisioned');
    const slug = opts.slug ?? app.requestedSubdomain ?? deriveSlug(app.businessName);
    if (!isAvailableSlugShape(slug)) throw new AppError('CONFLICT', `"${slug}" cannot be used as a handle; pass another with the slug option`);
    if (await this.prisma.tenant.findUnique({ where: { slug }, select: { id: true } })) throw new AppError('CONFLICT', `The handle "${slug}" is already taken; pass another with the slug option`);

    const owner = await this.accounts.createTenantUser({ email: app.email, name: app.ownerName, phone: undefined });
    const tenantId = uuid7();
    const token = randomBytes(32).toString('base64url');
    try {
      await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.tenantApplication.updateMany({ where: { id, status: 'APPROVED' }, data: { status: 'PROVISIONED' } });
        if (claimed.count !== 1) throw new AppError('CONFLICT', 'Someone else just provisioned this application');
        await tx.tenant.create({ data: { id: tenantId, slug, name: app.businessName, type: app.type, status: 'PENDING', createdBy: actor.sub } });
        await tx.tenantApplication.update({ where: { id }, data: { tenantId } });
        await tx.tenantMembership.create({ data: { id: uuid7(), tenantId, userId: owner.id, role: 'OWNER', createdBy: actor.sub } });
        await tx.tenantInvite.create({ data: { id: uuid7(), tenantId, userId: owner.id, role: 'OWNER', tokenHash: sha256(token), expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000), invitedBy: actor.sub } });
        await tx.tenantApplicationEvent.create({ data: { id: uuid7(), applicationId: id, actorId: actor.sub, action: 'provisioned', note: `tenant ${slug}` } });
        await this.audit.record({ actorId: actor.sub, action: 'tenant.application.provision', entityType: 'TenantApplication', entityId: id, after: { tenantId, slug } }, tx);
      });
    } catch (err) {
      // The owner row was created before the transaction; do not leave a login that nothing refers to.
      await this.prisma.user.delete({ where: { id: owner.id } }).catch(() => undefined);
      throw err;
    }
    await this.sendInvite(app.email, app.ownerName, app.businessName, token, tenantId);
    return { tenantId, slug, ownerUserId: owner.id, inviteToken: token, inviteExpiresInDays: INVITE_TTL_DAYS };
  }

  /** Whether an owner could be created with this email (no account uses it yet). Lets the form say so before the last step. */
  async ownerEmailAvailable(email: string): Promise<boolean> {
    return !(await this.prisma.user.findUnique({ where: { email: email.trim().toLowerCase() }, select: { id: true } }));
  }

  /**
   * "Add business" in one step: the business, its owner and the invitation. If any part fails nothing is left behind,
   * and an email that already belongs to someone is refused before anything is created.
   */
  async createWithOwner(actor: AuthUser, input: { name: string; slug?: string; type: 'FRANCHISE' | 'WHITE_LABEL' | 'LEAD_BASED'; ownerName: string; ownerEmail: string; agreementTemplateId?: string }) {
    const email = input.ownerEmail.trim().toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email }, select: { id: true } })) throw new AppError('CONFLICT', 'An account with this email already exists');
    const tenant = await this.tenants.create(actor, { name: input.name, slug: input.slug, type: input.type });
    try {
      // Attached before the invitation goes out, so the email carries it and the owner can accept it with their account.
      if (input.agreementTemplateId) await this.agreements.attach(actor, tenant.id, { templateId: input.agreementTemplateId });
      const owner = await this.addOwner(actor, tenant.id, { name: input.ownerName, email });
      return { tenant, ...owner };
    } catch (err) {
      await this.prisma.tenant.delete({ where: { id: tenant.id } }).catch(() => undefined);
      throw err;
    }
  }

  /**
   * For a business that was added by hand (no application): create its owner and send the invitation. A business has
   * exactly one owner, so this is refused once one exists.
   */
  async addOwner(actor: AuthUser, tenantId: string, input: { name: string; email: string }) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new AppError('NOT_FOUND', 'Business not found');
    if (tenant.type === 'PLATFORM') throw new AppError('CONFLICT', 'AnytymFly Direct has no owner account');
    if (await this.prisma.tenantMembership.findFirst({ where: { tenantId, role: 'OWNER' }, select: { id: true } })) throw new AppError('CONFLICT', 'This business already has an owner');
    const owner = await this.accounts.createTenantUser({ email: input.email, name: input.name.trim() });
    const token = randomBytes(32).toString('base64url');
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.tenantMembership.create({ data: { id: uuid7(), tenantId, userId: owner.id, role: 'OWNER', createdBy: actor.sub } });
        await tx.tenantInvite.create({ data: { id: uuid7(), tenantId, userId: owner.id, role: 'OWNER', tokenHash: sha256(token), expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000), invitedBy: actor.sub } });
        await this.audit.record({ actorId: actor.sub, action: 'tenant.owner.add', entityType: 'Tenant', entityId: tenantId, after: { userId: owner.id } }, tx);
      });
    } catch (err) {
      await this.prisma.user.delete({ where: { id: owner.id } }).catch(() => undefined);
      throw err;
    }
    await this.sendInvite(input.email.trim().toLowerCase(), input.name.trim(), tenant.name, token, tenantId);
    return { ownerUserId: owner.id, inviteToken: token, inviteExpiresInDays: INVITE_TTL_DAYS };
  }

  /** New link for an owner who has not set a password yet. Older unused links stop working. */
  async resendOwnerInvite(actor: AuthUser, tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new AppError('NOT_FOUND', 'Business not found');
    const owner = await this.prisma.tenantMembership.findFirst({ where: { tenantId, role: 'OWNER' } });
    if (!owner) throw new AppError('CONFLICT', 'This business has no owner');
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: owner.userId }, include: { staff: true } });
    if (user.staff) throw new AppError('CONFLICT', 'The owner has already set a password');
    const token = randomBytes(32).toString('base64url');
    await this.prisma.$transaction([
      this.prisma.tenantInvite.deleteMany({ where: { tenantId, userId: user.id, usedAt: null } }),
      this.prisma.tenantInvite.create({ data: { id: uuid7(), tenantId, userId: user.id, role: 'OWNER', tokenHash: sha256(token), expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000), invitedBy: actor.sub } }),
    ]);
    await this.audit.record({ actorId: actor.sub, action: 'tenant.owner_invite.resend', entityType: 'Tenant', entityId: tenantId });
    await this.sendInvite(user.email!, user.name ?? '', tenant.name, token, tenantId);
    return { inviteToken: token, inviteExpiresInDays: INVITE_TTL_DAYS };
  }

  /** Offline-signed agreement recorded by staff. (The owner can also accept online through the invitation.) */
  async recordAgreement(actor: AuthUser, tenantId: string, version: string) {
    const before = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!before) throw new AppError('NOT_FOUND', 'Business not found');
    const after = await this.prisma.tenant.update({ where: { id: tenantId }, data: { agreementAcceptedAt: new Date(), agreementVersion: version } });
    await this.prisma.agreementEvent.create({ data: { id: uuid7(), tenantId, kind: 'RECORDED_OFFLINE', actorId: actor.sub, actorType: 'STAFF', detail: { version } } });
    await this.audit.record({ actorId: actor.sub, action: 'tenant.agreement.record', entityType: 'Tenant', entityId: tenantId, before: { v: before.agreementVersion }, after: { v: version } });
    return after;
  }

  // -- the invited owner (public) --------------------------------------------------------------------------

  /** What an invitation is for, so the page can say who is signing up and what is still needed. Same "invalid" answer as accepting. */
  async previewInvite(token: string) {
    const invite = await this.prisma.tenantInvite.findUnique({ where: { tokenHash: sha256(token) }, include: { tenant: { select: { name: true, status: true } } } });
    if (!invite || invite.usedAt || invite.expiresAt < new Date() || invite.tenant.status === 'TERMINATED') throw new AppError('NOT_FOUND', 'This invitation is invalid or has expired');
    const user = await this.prisma.user.findUnique({ where: { id: invite.userId }, select: { email: true, name: true, staff: { select: { userId: true } } } });
    if (!user) throw new AppError('NOT_FOUND', 'This invitation is invalid or has expired');
    const agreements = invite.role === 'OWNER' ? (await this.agreements.pendingForInvite(invite.tenantId)).map((a) => ({ id: a.id, title: a.title, version: a.version, summary: a.summary })) : [];
    return { businessName: invite.tenant.name, email: user.email, name: user.name, role: invite.role, needsPassword: !user.staff, requiresAgreement: invite.role === 'OWNER', agreements };
  }

  /**
   * Turns a valid invitation into a login (and, for the owner, records the agreement). One use only.
   * A person who already has a tenant login just joins; they are not asked to set a password again.
   */
  async acceptInvite(token: string, input: { password?: string; acceptAgreement: boolean; typedName?: string }, meta: { ip?: string; userAgent?: string } = {}) {
    const invalid = () => new AppError('NOT_FOUND', 'This invitation is invalid or has expired');
    const invite = await this.prisma.tenantInvite.findUnique({ where: { tokenHash: sha256(token) }, include: { tenant: true } });
    if (!invite || invite.usedAt || invite.expiresAt < new Date() || invite.tenant.status === 'TERMINATED') throw invalid();
    const isOwner = invite.role === 'OWNER';
    if (isOwner && !input.acceptAgreement) throw new AppError('VALIDATION_FAILED', 'You must accept the agreement to continue');
    const user = await this.prisma.user.findUnique({ where: { id: invite.userId }, include: { staff: true } });
    if (!user || user.kind !== 'TENANT' || user.status !== 'ACTIVE') throw invalid();
    const needsPassword = !user.staff;
    const pendingAgreements = isOwner ? await this.agreements.pendingForInvite(invite.tenantId) : [];
    if (pendingAgreements.length && (input.typedName?.trim().length ?? 0) < 2) throw new AppError('VALIDATION_FAILED', 'Type your full name to accept the agreement');
    if (needsPassword && (input.password?.length ?? 0) < 12) throw new AppError('VALIDATION_FAILED', 'Password must be at least 12 characters');

    const { count } = await this.prisma.tenantInvite.updateMany({ where: { id: invite.id, usedAt: null }, data: { usedAt: new Date() } });
    if (count !== 1) throw invalid();
    try {
      if (needsPassword) await this.accounts.setInitialTenantPassword(invite.userId, input.password!);
      // Accepting the invitation accepts the agreement that was sent with it, with the owner's typed name on record.
      for (const a of pendingAgreements) await this.agreements.accept({ tenantId: invite.tenantId, userId: invite.userId }, a.id, { typedName: input.typedName! }, meta);
    } catch (err) {
      await this.prisma.tenantInvite.update({ where: { id: invite.id }, data: { usedAt: null } });
      throw err;
    }
    await this.prisma.tenantMembership.updateMany({ where: { tenantId: invite.tenantId, userId: invite.userId, status: 'INVITED' }, data: { status: 'ACTIVE' } });
    if (isOwner) await this.prisma.tenant.updateMany({ where: { id: invite.tenantId, agreementAcceptedAt: null }, data: { agreementAcceptedAt: new Date(), agreementVersion: AGREEMENT_VERSION } });
    await this.audit.record({ actorId: invite.userId, action: 'tenant.invite.accept', entityType: 'Tenant', entityId: invite.tenantId, after: { role: invite.role, ...(isOwner ? { agreement: AGREEMENT_VERSION } : {}) } });
    return { tenantId: invite.tenantId, slug: invite.tenant.slug, status: invite.tenant.status };
  }

  /** One agreement's PDF for the person holding a valid invitation (POST, so the token stays out of URLs). */
  async inviteAgreementFile(token: string, agreementId: string): Promise<{ fileName: string; body: Buffer }> {
    const invite = await this.prisma.tenantInvite.findUnique({ where: { tokenHash: sha256(token) } });
    if (!invite || invite.usedAt || invite.expiresAt < new Date() || invite.role !== 'OWNER') throw new AppError('NOT_FOUND', 'This invitation is invalid or has expired');
    return this.agreements.pendingFile(invite.tenantId, agreementId);
  }

  // -- helpers ---------------------------------------------------------------------------------------------

  private async owned(reference: string, email: string) {
    const app = await this.prisma.tenantApplication.findUnique({ where: { reference: reference.trim().toUpperCase() } });
    if (!app || app.email.toLowerCase() !== email.trim().toLowerCase()) throw new AppError('NOT_FOUND', 'Application not found');
    return app;
  }

  private clean(i: ApplicationInput): Omit<Prisma.TenantApplicationUncheckedCreateInput, 'id' | 'reference'> {
    if (!['FRANCHISE', 'WHITE_LABEL', 'LEAD_BASED'].includes(i.type)) throw new AppError('VALIDATION_FAILED', 'type must be FRANCHISE, WHITE_LABEL or LEAD_BASED');
    const gstin = i.gstin?.trim().toUpperCase() || undefined;
    if (gstin && !GSTIN.test(gstin)) throw new AppError('VALIDATION_FAILED', 'GSTIN is not valid');
    const domain = i.requestedDomain?.trim() ? normaliseDomain(i.requestedDomain) : undefined;
    if (i.requestedDomain?.trim() && !domain) throw new AppError('VALIDATION_FAILED', 'Requested domain must be a plain hostname such as www.example.com');
    const sub = i.requestedSubdomain?.trim().toLowerCase() || undefined;
    if (sub && !isAvailableSlugShape(sub)) throw new AppError('VALIDATION_FAILED', `The subdomain "${sub}" is not available`);
    if (i.type !== 'WHITE_LABEL' && (domain || sub)) throw new AppError('VALIDATION_FAILED', 'Only white-label partners get their own domain or subdomain');
    return {
      businessName: i.businessName.trim(),
      type: i.type,
      ownerName: i.ownerName.trim(),
      email: i.email.trim().toLowerCase(),
      phone: i.phone.trim(),
      address: i.address.trim(),
      country: i.country.trim(),
      state: i.state.trim(),
      city: i.city.trim(),
      registrationNumber: i.registrationNumber?.trim() || undefined,
      gstin,
      requestedDomain: domain,
      requestedSubdomain: sub,
      description: i.description?.trim() || undefined,
    };
  }

  private async sendInvite(to: string, name: string, businessName: string, token: string, tenantId: string): Promise<void> {
    // The agreement(s) the owner will be asked to accept travel with the invitation as PDF attachments.
    const pending = await this.agreements.pendingForInvite(tenantId);
    const documents = pending.map((a) => ({ bucket: 'private', key: a.fileKey, filename: a.fileName, mime: a.contentType }));
    const agreementNote = pending.length ? `The partner agreement (${pending.map((a) => `${a.title} ${a.version}`).join(', ')}) is attached to this email as a PDF. Please read it: you will be asked to accept it when you set up your account.` : '';
    await this.mail(to, 'tenant.invite', { name, businessName, days: INVITE_TTL_DAYS, agreementNote, link: `${this.cfg.ADMIN_WEB_URL}/accept-invite?token=${encodeURIComponent(token)}` }, documents);
  }

  private async mail(to: string, templateKey: string, data: Record<string, unknown>, documents?: NonNullable<Extract<NotificationJob, { kind: 'direct' }>['documents']>): Promise<void> {
    const job: NotificationJob = { kind: 'direct', channel: 'EMAIL', to, templateKey, data, critical: true, ...(documents?.length ? { documents } : {}) };
    await this.queues.add(QUEUES.NOTIFICATIONS, templateKey, job).catch(() => undefined);
  }
}
