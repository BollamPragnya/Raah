import { Injectable } from '@nestjs/common';
import { AuditService } from '../../../common/audit/audit.service';
import { SYSTEM_ACTOR_ID } from '../../../common/audit/system-actor';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { DomainEvent } from '../../../common/events/event-catalog';
import { OnDomainEvent } from '../../../common/outbox/event-handler.decorator';
import { FeaturesService, FranchiseService, SubscriptionsService } from '../../tenant-finance';
import { AgreementsService } from './agreements.service';
import { DomainsService } from './domains.service';
import { deriveSlug, isAvailableSlugShape } from '../domain/handles';

@Injectable()
export class TenantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly subs: SubscriptionsService,
    private readonly features: FeaturesService,
    private readonly domains: DomainsService,
    private readonly franchise: FranchiseService,
    private readonly agreements: AgreementsService,
  ) {}

  /** The caller's own businesses, for the switcher. Pending tenants are listed (not usable yet) so an owner sees where they stand. */
  async myMemberships(userId: string) {
    const rows = await this.prisma.tenantMembership.findMany({
      where: { userId, status: 'ACTIVE', tenant: { status: { in: ['PENDING', 'ACTIVE', 'SUSPENDED'] } } },
      select: { role: true, tenant: { select: { id: true, slug: true, name: true, type: true, status: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({ ...r.tenant, role: r.role, usable: r.tenant.status === 'ACTIVE' }));
  }

  async current(t: TenantContext) {
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: t.tenantId }, select: { id: true, slug: true, name: true, type: true, status: true } });
    // The modules this business gets (its model's defaults, adjusted by AnytymFly): the portal builds its menu from this.
    return { tenant, role: t.role, permissions: t.permissions, features: (await this.features.forTenant(t.tenantId)).features, services: await this.subs.allowedServices(t.tenantId) };
  }

  // -- platform staff (routes are @Roles('ADMIN')) ------------------------------------------------------------

  async list(filter: { type?: string; status?: string }) {
    const rows = await this.prisma.tenant.findMany({
      where: { type: filter.type as never, status: filter.status as never },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { _count: { select: { members: true } } },
    });
    // For a business that is waiting to go live: what is still missing (empty = ready, click Activate).
    return Promise.all(rows.map(async (t) => (t.status === 'PENDING' && t.type !== 'PLATFORM' ? { ...t, blockers: await this.activationBlockers(t) } : t)));
  }

  /** Everything between a pending business and going live, in plain words. Empty means it can be activated now. */
  async activationBlockers(t: { id: string; type: string; status: string; agreementAcceptedAt: Date | null }): Promise<string[]> {
    const out: string[] = [];
    if (!t.agreementAcceptedAt) out.push('The owner has not accepted the agreement yet');
    else if (await this.agreements.hasPending(t.id)) out.push('An agreement is waiting for the owner to accept it');
    const sub = await this.subs.activationBlocker(t.id);
    if (sub) out.push(sub);
    if (t.type === 'FRANCHISE' && t.status !== 'SUSPENDED') {
      const f = await this.franchise.activationBlocker(t.id);
      if (f) out.push(f);
    }
    return out;
  }

  async get(id: string) {
    const t = await this.prisma.tenant.findUnique({ where: { id }, include: { _count: { select: { members: true } } } });
    if (!t) throw new AppError('NOT_FOUND', 'Business not found');
    // The owner's name and email, so staff can see who the business belongs to.
    const m = await this.prisma.tenantMembership.findFirst({ where: { tenantId: id, role: 'OWNER' }, select: { userId: true, status: true } });
    const u = m ? await this.prisma.user.findUnique({ where: { id: m.userId }, select: { name: true, email: true, staff: { select: { userId: true } } } }) : null;
    // The owner counts as having accepted once they have set a password from the invitation (the membership itself exists from the start).
    return { ...t, owner: u ? { name: u.name, email: u.email, status: u.staff ? 'ACCEPTED' : 'INVITED' } : null };
  }

  /** Platform staff create the tenant record; onboarding (applications, agreement, owner account) builds on this. */
  async create(actor: AuthUser, input: { name: string; slug?: string; type: 'FRANCHISE' | 'WHITE_LABEL' | 'LEAD_BASED' }) {
    const slug = input.slug?.trim() ? input.slug.trim() : await this.freeSlug(input.name);
    if (!isAvailableSlugShape(slug)) throw new AppError('CONFLICT', 'That handle is not available');
    if (await this.prisma.tenant.findUnique({ where: { slug }, select: { id: true } })) throw new AppError('CONFLICT', 'That handle is already taken');
    const tenant = await this.prisma.tenant.create({ data: { id: uuid7(), name: input.name.trim(), slug, type: input.type, status: 'PENDING', createdBy: actor.sub } });
    await this.audit.record({ actorId: actor.sub, action: 'tenant.create', entityType: 'Tenant', entityId: tenant.id, after: tenant });
    return tenant;
  }

  /** A handle from the business name that is valid and not taken ("abc-travels", then "abc-travels-2", ...). */
  async freeSlug(name: string): Promise<string> {
    const base = deriveSlug(name);
    for (let i = 1; i <= 20; i++) {
      const candidate = i === 1 ? base : `${base.slice(0, 36)}-${i}`;
      if (isAvailableSlugShape(candidate) && !(await this.prisma.tenant.findUnique({ where: { slug: candidate }, select: { id: true } }))) return candidate;
    }
    throw new AppError('CONFLICT', 'Could not find a free handle for that name; type one');
  }

  async setStatus(actor: AuthUser, id: string, status: 'ACTIVE' | 'SUSPENDED', reason?: string) {
    const before = await this.get(id);
    if (before.type === 'PLATFORM') throw new AppError('FORBIDDEN', 'The AnytymFly Direct business cannot be suspended');
    if (before.status === 'TERMINATED') throw new AppError('CONFLICT', 'This business is terminated');
    if (status === 'ACTIVE' && !before.agreementAcceptedAt) throw new AppError('CONFLICT', 'The partner agreement has not been accepted yet. Click "Record agreement", or ask the owner to accept the invitation.');
    if (status === 'ACTIVE' && (await this.agreements.hasPending(id))) throw new AppError('CONFLICT', 'An agreement is waiting for the business to accept it. It can be activated once it has.');
    if (status === 'ACTIVE') {
      const blocker = await this.subs.activationBlocker(id);
      if (blocker) throw new AppError('CONFLICT', blocker);
      // A franchise must also be approved, paid up and documented (joining fee, security deposit, required documents).
      if (before.type === 'FRANCHISE' && before.status !== 'SUSPENDED') {
        const franchiseBlocker = await this.franchise.activationBlocker(id);
        if (franchiseBlocker) throw new AppError('CONFLICT', franchiseBlocker);
      }
    }
    if (status === 'SUSPENDED' && !reason?.trim()) throw new AppError('CONFLICT', 'A reason is required to suspend');
    const after = await this.prisma.tenant.update({
      where: { id },
      data: status === 'ACTIVE' ? { status, activatedAt: before.activatedAt ?? new Date(), suspendedAt: null, suspendReason: null } : { status, suspendedAt: new Date(), suspendReason: reason!.trim() },
    });
    await this.franchise.onStatus(id, status, reason);
    if (status === 'ACTIVE' && ['WHITE_LABEL', 'LEAD_BASED', 'FRANCHISE'].includes(after.type)) await this.domains.ensureSubdomain(after.id, after.slug);
    await this.audit.record({ actorId: actor.sub, action: `tenant.${status.toLowerCase()}`, entityType: 'Tenant', entityId: id, before, after });
    return after;
  }

  /**
   * A business waiting to go live paid something: switch it on if nothing else is missing (agreement accepted, plan and
   * first invoice paid, and for a franchise the approval, deposit and documents). Anything still missing just leaves it
   * pending, so staff are never needed for the routine case. Re-running is harmless.
   */
  @OnDomainEvent('tenant.billing_settled')
  async onBillingSettled(e: DomainEvent<'tenant.billing_settled'>): Promise<void> {
    const t = await this.prisma.tenant.findUnique({ where: { id: e.payload.tenantId }, select: { status: true, type: true } });
    if (!t || t.status !== 'PENDING' || t.type === 'PLATFORM') return;
    try {
      await this.setStatus({ sub: SYSTEM_ACTOR_ID } as AuthUser, e.payload.tenantId, 'ACTIVE');
    } catch (err) {
      if (!(err instanceof AppError)) throw err; // a blocker (CONFLICT) means "not ready yet"
    }
  }

  /** A subscription ran past its grace period: switch the business off. Re-running is harmless. */
  @OnDomainEvent('tenant.subscription_lapsed')
  async onLapsed(e: DomainEvent<'tenant.subscription_lapsed'>): Promise<void> {
    const { count } = await this.prisma.tenant.updateMany({ where: { id: e.payload.tenantId, status: 'ACTIVE', type: { not: 'PLATFORM' } }, data: { status: 'SUSPENDED', suspendedAt: new Date(), suspendReason: e.payload.reason } });
    if (count === 1) await this.franchise.onStatus(e.payload.tenantId, 'SUSPENDED', e.payload.reason);
    if (count === 1) await this.audit.record({ actorId: SYSTEM_ACTOR_ID, action: 'tenant.suspended', entityType: 'Tenant', entityId: e.payload.tenantId, after: { reason: e.payload.reason } });
  }

  /**
   * Rename a business, or change its handle. The handle is also its web address, so it can only change while the
   * business is still PENDING (before anyone has been given a link). Type and status are not editable here.
   */
  async update(actor: AuthUser, id: string, patch: { name?: string; slug?: string }) {
    const before = await this.get(id);
    if (before.type === 'PLATFORM') throw new AppError('FORBIDDEN', 'AnytymFly Direct cannot be edited here');
    const data: { name?: string; slug?: string } = {};
    if (patch.name !== undefined) {
      const name = patch.name.trim();
      if (name.length < 2 || name.length > 120) throw new AppError('VALIDATION_FAILED', 'The business name must be 2-120 characters');
      data.name = name;
    }
    if (patch.slug !== undefined && patch.slug !== before.slug) {
      if (before.status !== 'PENDING') throw new AppError('CONFLICT', 'The handle can only be changed before the business is activated');
      if (!isAvailableSlugShape(patch.slug)) throw new AppError('CONFLICT', 'That handle is not available');
      if (await this.prisma.tenant.findUnique({ where: { slug: patch.slug }, select: { id: true } })) throw new AppError('CONFLICT', 'That handle is already taken');
      data.slug = patch.slug;
    }
    if (Object.keys(data).length === 0) return before;
    const after = await this.prisma.tenant.update({ where: { id }, data, include: { _count: { select: { members: true } } } });
    await this.audit.record({ actorId: actor.sub, action: 'tenant.update', entityType: 'Tenant', entityId: id, before: { name: before.name, slug: before.slug }, after: { name: after.name, slug: after.slug } });
    return after;
  }

  /**
   * Permanently deletes a business that never did anything: not active, and no bookings, money, customers or leads.
   * A business with history cannot be deleted (it would erase financial records) - suspend it instead.
   * Its team accounts are deleted too, unless the person also belongs to another business.
   */
  async remove(actor: AuthUser, id: string): Promise<void> {
    const t = await this.get(id);
    if (t.type === 'PLATFORM') throw new AppError('FORBIDDEN', 'AnytymFly Direct cannot be deleted');
    if (t.status === 'ACTIVE') throw new AppError('CONFLICT', 'Suspend the business before deleting it');
    const [bookings, attributed, deposits, agreements, ledger, payouts, paidInvoices, leads, customers] = await Promise.all([
      this.prisma.booking.count({ where: { tenantId: id } }),
      this.prisma.bookingAttribution.count({ where: { tenantId: id } }), // storefront bookings: their FK to the business is RESTRICT
      this.prisma.franchiseDepositTransaction.count({ where: { tenantId: id } }), // append-only financial history
      this.prisma.tenantAgreement.count({ where: { tenantId: id } }), // signed documents are never deleted
      this.prisma.tenantLedgerEntry.count({ where: { tenantId: id } }),
      this.prisma.tenantPayout.count({ where: { tenantId: id } }),
      this.prisma.tenantInvoice.count({ where: { tenantId: id, status: 'PAID' } }),
      this.prisma.tenantLead.count({ where: { tenantId: id } }),
      this.prisma.tenantCustomer.count({ where: { tenantId: id } }),
    ]);
    const history = [(bookings || attributed) && `${Math.max(bookings, attributed)} booking(s)`, ledger && 'wallet history', deposits && 'deposit history', agreements && 'agreements', payouts && 'payouts', paidInvoices && 'paid invoices', leads && `${leads} lead(s)`, customers && `${customers} customer(s)`].filter(Boolean);
    if (history.length) throw new AppError('CONFLICT', `This business has ${history.join(', ')} and cannot be deleted. Suspend it instead.`);

    const people = (await this.prisma.tenantMembership.findMany({ where: { tenantId: id }, select: { userId: true } })).map((m) => m.userId);
    await this.prisma
      .inTransaction(async (tx) => {
      // Rows with no foreign key to the business: remove the ones that can only be leftovers.
      // The one deliberate exception to the append-only subscription history (see migration tenant_purge_subscription_events).
      await tx.$executeRaw`SELECT set_config('app.purge_tenant', 'on', true)`;
      await tx.tenantInvoice.deleteMany({ where: { tenantId: id } });
      await tx.tenantMarkupRule.deleteMany({ where: { tenantId: id } });
      await tx.tenant.delete({ where: { id } }); // memberships, invites, branches, subscription, terms, wallet, branding, domains cascade
      const stillMembers = new Set((await tx.tenantMembership.findMany({ where: { userId: { in: people } }, select: { userId: true } })).map((m) => m.userId));
      await tx.user.deleteMany({ where: { id: { in: people.filter((u) => !stillMembers.has(u)) }, kind: 'TENANT' } });
      await this.audit.record({ actorId: actor.sub, action: 'tenant.delete', entityType: 'Tenant', entityId: id, before: { name: t.name, slug: t.slug, type: t.type, status: t.status, members: people.length } }, tx);
    })
      .catch((err: unknown) => {
        // A foreign key we did not anticipate: say so instead of an opaque 500.
        if ((err as { code?: string }).code === 'P2003') throw new AppError('CONFLICT', 'This business is still referenced by other records and cannot be deleted. Suspend it instead.');
        throw err;
      });
    this.domains.clearCache();
  }
}
