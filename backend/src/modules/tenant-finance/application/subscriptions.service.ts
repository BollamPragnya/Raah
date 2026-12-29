import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, SubscriptionPlan, TenantInvoice, TenantSubscription } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AuditService } from '../../../common/audit/audit.service';
import { SYSTEM_ACTOR_ID } from '../../../common/audit/system-actor';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { SERVICE_KEYS } from '../../site-access';
import { Entitlements, paymentTypeForInvoice, PlanFeatures, SUPPORT_LEVELS, TIERS, proratedUpgrade, Interval, PRODUCT_SERVICE, INTERVALS, invoiceNumber, periodEnd, priceFor, taxOn, withinLimit } from '../domain/finance';
import { LedgerService } from './ledger.service';

const DAY = 86_400_000;
const SERVICE_NAME: Record<string, string> = { holidays: 'holiday packages', experiences: 'experiences', cruises: 'cruises' };
/** Subscriptions under which a business may keep trading. PENDING and CANCELLED may not. */
const OPERATING = ['TRIALING', 'ACTIVE', 'PAST_DUE'];

export interface PlanInput {
  code: string;
  name: string;
  description?: string;
  monthlyPaise: number;
  quarterlyPaise: number;
  annualPaise: number;
  maxBranches?: number | null;
  maxEmployees?: number | null;
  maxDomains?: number | null;
  /** Travel services the plan includes (Services & access keys). Empty or missing = all of them. */
  services?: string[];
  /** One-time onboarding fee (whole rupees, in paise). */
  setupFeePaise?: number;
  tier?: string | null;
  gracePeriodDays?: number | null;
  features?: PlanFeatures;
  active?: boolean;
}

const entitlementsOf = (plan: Pick<SubscriptionPlan, 'entitlements'>): Entitlements => (plan.entitlements ?? {}) as Entitlements;

/** Plans, a business's subscription, the invoices it generates, and what the plan allows. */
@Injectable()
export class SubscriptionsService {
  private readonly logger = new Logger(SubscriptionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  // -- plans -----------------------------------------------------------------------------------------------

  listPlans(onlyActive = false) {
    return this.prisma.subscriptionPlan.findMany({ where: onlyActive ? { active: true } : {}, orderBy: { monthlyPaise: 'asc' } });
  }

  async createPlan(actorId: string, i: PlanInput) {
    this.validatePlan(i);
    try {
      const plan = await this.prisma.subscriptionPlan.create({ data: { id: uuid7(), code: i.code.trim().toUpperCase(), name: i.name.trim(), description: i.description?.trim(), monthlyPaise: i.monthlyPaise, quarterlyPaise: i.quarterlyPaise, annualPaise: i.annualPaise, entitlements: this.entitlements(i) as Prisma.InputJsonValue, setupFeePaise: i.setupFeePaise ?? 0, tier: i.tier ?? null, gracePeriodDays: i.gracePeriodDays ?? null, features: (i.features ?? {}) as Prisma.InputJsonValue, active: i.active ?? true, createdBy: actorId } });
      await this.audit.record({ actorId, action: 'tenant.plan.create', entityType: 'SubscriptionPlan', entityId: plan.id, after: plan });
      return plan;
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') throw new AppError('CONFLICT', 'A plan with this code already exists');
      throw err;
    }
  }

  /** Changing a plan never changes what existing subscribers pay: their price was copied when they subscribed. */
  async updatePlan(actorId: string, id: string, i: Partial<PlanInput>) {
    const before = await this.prisma.subscriptionPlan.findUnique({ where: { id } });
    if (!before) throw new AppError('NOT_FOUND', 'Plan not found');
    const merged = { code: before.code, name: before.name, monthlyPaise: before.monthlyPaise, quarterlyPaise: before.quarterlyPaise, annualPaise: before.annualPaise, setupFeePaise: before.setupFeePaise, tier: before.tier, gracePeriodDays: before.gracePeriodDays, features: before.features as PlanFeatures, ...entitlementsOf(before), ...i };
    this.validatePlan(merged);
    const plan = await this.prisma.subscriptionPlan.update({ where: { id }, data: { name: i.name?.trim(), description: i.description?.trim(), monthlyPaise: i.monthlyPaise, quarterlyPaise: i.quarterlyPaise, annualPaise: i.annualPaise, setupFeePaise: i.setupFeePaise, tier: i.tier, gracePeriodDays: i.gracePeriodDays, features: i.features as Prisma.InputJsonValue | undefined, active: i.active, ...(i.maxBranches !== undefined || i.maxEmployees !== undefined || i.maxDomains !== undefined || i.services !== undefined ? { entitlements: this.entitlements({ ...entitlementsOf(before), ...i } as PlanInput) as Prisma.InputJsonValue } : {}) } });
    await this.audit.record({ actorId, action: 'tenant.plan.update', entityType: 'SubscriptionPlan', entityId: id, before, after: plan });
    return plan;
  }

  /**
   * Removes a plan nobody has ever used. A plan a business has (or had) is part of its history, so it can only be hidden.
   */
  async deletePlan(actorId: string, id: string): Promise<void> {
    const plan = await this.prisma.subscriptionPlan.findUnique({ where: { id } });
    if (!plan) throw new AppError('NOT_FOUND', 'Plan not found');
    const [used, pending] = await Promise.all([this.prisma.tenantSubscription.count({ where: { planId: id } }), this.prisma.tenantSubscription.count({ where: { pendingPlanId: id } })]);
    if (used || pending) throw new AppError('CONFLICT', 'Businesses are or were on this plan, so it cannot be deleted. Hide it instead.');
    await this.prisma.subscriptionPlan.delete({ where: { id } });
    await this.audit.record({ actorId, action: 'tenant.plan.delete', entityType: 'SubscriptionPlan', entityId: id, before: plan });
  }

  private validatePlan(i: Pick<PlanInput, 'code' | 'name' | 'monthlyPaise' | 'quarterlyPaise' | 'annualPaise' | 'setupFeePaise' | 'tier' | 'gracePeriodDays' | 'features'> & Entitlements) {
    if (i.setupFeePaise !== undefined && (!Number.isInteger(i.setupFeePaise) || i.setupFeePaise < 0 || i.setupFeePaise % 100 !== 0)) throw new AppError('VALIDATION_FAILED', 'The setup fee must be a whole-rupee amount');
    for (const v of [i.monthlyPaise, i.quarterlyPaise, i.annualPaise]) if (v % 100 !== 0) throw new AppError('VALIDATION_FAILED', 'Prices must be whole-rupee amounts');
    if (i.tier && !(TIERS as readonly string[]).includes(i.tier)) throw new AppError('VALIDATION_FAILED', 'Unknown tier');
    if (i.gracePeriodDays !== undefined && i.gracePeriodDays !== null && (!Number.isInteger(i.gracePeriodDays) || i.gracePeriodDays < 0 || i.gracePeriodDays > 90)) throw new AppError('VALIDATION_FAILED', 'Grace period is 0-90 days');
    if (i.features?.support && !(SUPPORT_LEVELS as readonly string[]).includes(i.features.support)) throw new AppError('VALIDATION_FAILED', 'Unknown support level');
    if (i.features?.additional?.some((a) => a.length > 80 || /[<>]/.test(a))) throw new AppError('VALIDATION_FAILED', 'Additional permissions are up to 80 characters, without < or >');
    if (i.maxDomains !== undefined && i.maxDomains !== null && (!Number.isInteger(i.maxDomains) || i.maxDomains < 0)) throw new AppError('VALIDATION_FAILED', 'Domain allowance must be a whole number, zero or more');
    if (!/^[A-Za-z0-9_-]{2,30}$/.test(i.code)) throw new AppError('VALIDATION_FAILED', 'Plan code: 2-30 letters, digits, - or _');
    for (const v of [i.monthlyPaise, i.quarterlyPaise, i.annualPaise]) if (!Number.isInteger(v) || v < 0) throw new AppError('VALIDATION_FAILED', 'Prices must be whole paise, zero or more');
    for (const v of [i.maxBranches, i.maxEmployees]) if (v !== undefined && v !== null && (!Number.isInteger(v) || v < 0)) throw new AppError('VALIDATION_FAILED', 'Limits must be whole numbers, zero or more');
    for (const k of i.services ?? []) if (!SERVICE_KEYS.includes(k)) throw new AppError('VALIDATION_FAILED', `Unknown service "${k}"`);
  }

  private entitlements(i: Entitlements): Entitlements {
    const services = [...new Set(i.services ?? [])];
    return { ...(typeof i.maxBranches === 'number' ? { maxBranches: i.maxBranches } : {}), ...(typeof i.maxEmployees === 'number' ? { maxEmployees: i.maxEmployees } : {}), ...(typeof i.maxDomains === 'number' ? { maxDomains: i.maxDomains } : {}), ...(services.length ? { services } : {}) };
  }

  // -- which travel services a business may use ------------------------------------------------------------

  /** The services this business may sell and show: its plan's list, or null for "all" (no plan list, a lead-based partner, AnytymFly itself). */
  async allowedServices(tenantId: string): Promise<string[] | null> {
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { type: true, subscription: { select: { plan: { select: { entitlements: true } } } } } });
    if (!t || t.type === 'PLATFORM' || t.type === 'LEAD_BASED') return null;
    const list = entitlementsOf(t.subscription?.plan ?? { entitlements: {} }).services;
    return list && list.length ? list : null;
  }

  /** Refuses a sale of a service the plan does not include, with the reason. */
  async assertService(tenantId: string, productType: string): Promise<void> {
    const service = PRODUCT_SERVICE[productType];
    if (service) await this.assertServiceKey(tenantId, service);
  }

  /** Same, for a service key from Services & access (bus, cabs, ...). */
  async assertServiceKey(tenantId: string, service: string): Promise<void> {
    const allowed = await this.allowedServices(tenantId);
    if (allowed && !allowed.includes(service)) throw new AppError('FORBIDDEN', `Your plan does not include ${SERVICE_NAME[service] ?? service}. Ask AnytymFly to add it to your plan.`);
  }

  /** The feature set of the business's plan (null = no plan, or a plan that sets none). */
  async planFeatures(tenantId: string): Promise<PlanFeatures | null> {
    const sub = await this.prisma.tenantSubscription.findUnique({ where: { tenantId }, select: { plan: { select: { features: true } } } });
    const f = (sub?.plan.features ?? {}) as PlanFeatures;
    return Object.keys(f).length ? f : null;
  }

  // -- a business's subscription ----------------------------------------------------------------------------

  async get(tenantId: string) {
    const sub = await this.prisma.tenantSubscription.findUnique({ where: { tenantId }, include: { plan: true } });
    const invoices = await this.prisma.tenantInvoice.findMany({ where: { tenantId }, orderBy: { issuedAt: 'desc' }, take: 24 });
    const [events, payments, pendingPlan] = await Promise.all([
      this.prisma.subscriptionEvent.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.commercialPayment.findMany({ where: { tenantId, type: { in: ['WHITE_LABEL_SETUP_FEE', 'WHITE_LABEL_SUBSCRIPTION', 'SUBSCRIPTION_RENEWAL', 'ADDITIONAL_SERVICE_FEE'] } }, orderBy: { createdAt: 'desc' }, take: 50 }),
      sub?.pendingPlanId ? this.prisma.subscriptionPlan.findUnique({ where: { id: sub.pendingPlanId }, select: { code: true, name: true } }) : null,
    ]);
    return { subscription: sub, entitlements: sub ? entitlementsOf(sub.plan) : null, features: sub ? ((sub.plan.features ?? {}) as PlanFeatures) : null, pendingChange: sub?.pendingMode ? { plan: pendingPlan, interval: sub.pendingInterval, mode: sub.pendingMode, invoiceId: sub.pendingInvoiceId } : null, invoices, events, payments };
  }

  /** Platform staff attach a plan. Only one subscription exists per business; it can be replaced while unpaid or cancelled. */
  async assign(actorId: string, tenantId: string, i: { planCode: string; interval: Interval; trialDays?: number; waived?: boolean; waiveSetupFee?: boolean }) {
    if (!(INTERVALS as readonly string[]).includes(i.interval)) throw new AppError('VALIDATION_FAILED', 'interval must be MONTHLY, QUARTERLY or ANNUAL');
    if (i.trialDays !== undefined && (!Number.isInteger(i.trialDays) || i.trialDays < 0 || i.trialDays > 90)) throw new AppError('VALIDATION_FAILED', 'Trial is 0-90 days');
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { type: true } });
    if (!tenant) throw new AppError('NOT_FOUND', 'Business not found');
    if (tenant.type === 'PLATFORM') throw new AppError('CONFLICT', 'AnytymFly Direct has no subscription');
    const plan = await this.prisma.subscriptionPlan.findUnique({ where: { code: i.planCode.trim().toUpperCase() } });
    if (!plan || !plan.active) throw new AppError('NOT_FOUND', 'Plan not found');
    const existing = await this.prisma.tenantSubscription.findUnique({ where: { tenantId } });
    if (existing && !['PENDING', 'CANCELLED'].includes(existing.status)) throw new AppError('CONFLICT', 'This business already has a live subscription');

    const now = new Date();
    const price = i.waived ? 0 : priceFor(plan, i.interval);
    const trialEndsAt = i.trialDays ? new Date(now.getTime() + i.trialDays * DAY) : undefined;
    const status = i.waived ? 'ACTIVE' : trialEndsAt ? 'TRIALING' : 'PENDING';
    const start = now;
    const end = trialEndsAt ?? periodEnd(now, i.interval);

    // The one-time onboarding fee is a white-label charge; staff may waive it, or the whole subscription.
    const setupFee = tenant.type === 'WHITE_LABEL' && !i.waived && !i.waiveSetupFee ? plan.setupFeePaise : 0;
    const sub = await this.prisma.inTransaction(async (tx) => {
      if (existing) {
        await tx.tenantInvoice.updateMany({ where: { subscriptionId: existing.id, status: 'ISSUED' }, data: { status: 'VOID' } });
        await tx.tenantSubscription.delete({ where: { id: existing.id } });
      }
      const created = await tx.tenantSubscription.create({ data: { id: uuid7(), tenantId, planId: plan.id, interval: i.interval, status, pricePaise: price, waived: !!i.waived, setupFeePaise: setupFee, gracePeriodDays: plan.gracePeriodDays, trialEndsAt, currentPeriodStart: start, currentPeriodEnd: end, createdBy: actorId } });
      // Without a trial or a waiver the first period is billed now; the subscription starts when that invoice is paid.
      if (status === 'PENDING') await this.invoice(tx, created, plan, start, end);
      if (setupFee > 0) await this.issue(tx, { tenantId, subscriptionId: created.id, kind: 'SETUP_FEE', start, end: start, subtotalPaise: setupFee, description: `${plan.name} plan, one-time onboarding fee` });
      await this.event(tx, { tenantId, subscriptionId: created.id, kind: 'CREATED', toPlan: plan.code, detail: { interval: i.interval, status, pricePaise: price, setupFeePaise: setupFee, waived: !!i.waived }, createdBy: actorId });
      if (status === 'ACTIVE') await this.event(tx, { tenantId, subscriptionId: created.id, kind: 'ACTIVATED', toPlan: plan.code, detail: { reason: 'waived' }, createdBy: actorId });
      await this.audit.record({ actorId, action: 'tenant.subscription.assign', entityType: 'Tenant', entityId: tenantId, after: { plan: plan.code, interval: i.interval, status, pricePaise: price, waived: !!i.waived } }, tx);
      return created;
    });
    return this.get(sub.tenantId);
  }

  /** The tenant (or staff) stops renewal at the end of the paid period. */
  async cancel(actorId: string, tenantId: string, atPeriodEnd = true) {
    const sub = await this.prisma.tenantSubscription.findUnique({ where: { tenantId } });
    if (!sub || sub.status === 'CANCELLED') throw new AppError('NOT_FOUND', 'No live subscription');
    await this.prisma.inTransaction(async (tx) => {
      if (atPeriodEnd) await tx.tenantSubscription.update({ where: { id: sub.id }, data: { cancelAtPeriodEnd: true } });
      else await tx.tenantSubscription.update({ where: { id: sub.id }, data: { status: 'CANCELLED', cancelAtPeriodEnd: false, pendingPlanId: null, pendingInterval: null, pendingMode: null, pendingInvoiceId: null } });
      await this.event(tx, { tenantId, subscriptionId: sub.id, kind: atPeriodEnd ? 'CANCEL_SCHEDULED' : 'CANCELLED', createdBy: actorId, detail: { atPeriodEnd } });
    });
    await this.audit.record({ actorId, action: 'tenant.subscription.cancel', entityType: 'Tenant', entityId: tenantId, after: { atPeriodEnd } });
    return this.get(tenantId);
  }

  /** A business may be switched on only with a paid, trialling or waived subscription. */
  async canActivate(tenantId: string): Promise<boolean> {
    if (await this.isLeadBased(tenantId)) return true; // no mandatory subscription or fee in this model
    if (await this.franchiseWithoutPlan(tenantId)) return true; // its joining fee, deposit and approval are checked by FranchiseService
    const sub = await this.prisma.tenantSubscription.findUnique({ where: { tenantId }, select: { id: true, status: true } });
    if (!sub || !['TRIALING', 'ACTIVE'].includes(sub.status)) return false;
    return !(await this.setupFeeUnpaid(sub.id));
  }

  private async setupFeeUnpaid(subscriptionId: string): Promise<boolean> {
    return (await this.prisma.tenantInvoice.count({ where: { subscriptionId, kind: 'SETUP_FEE', status: 'ISSUED' } })) > 0;
  }

  /** Why activation is refused: no plan at all, or a plan whose first invoice is not paid yet. */
  async activationBlocker(tenantId: string): Promise<string | null> {
    if (await this.canActivate(tenantId)) return null;
    const sub = await this.prisma.tenantSubscription.findUnique({ where: { tenantId }, select: { id: true, status: true } });
    if (sub && ['TRIALING', 'ACTIVE'].includes(sub.status) && (await this.setupFeeUnpaid(sub.id))) return 'The one-time onboarding (setup) fee has not been paid yet. The business pays it online from its Bills page, and then switches on by itself.';
    return sub
      ? 'The plan is assigned, but its first invoice is not paid yet. The business pays it online from its Bills page, and then switches on by itself.'
      : 'This business has no plan yet. Open it (click its name), assign a plan. The business pays the first invoice online and then switches on by itself.';
  }

  /** May this business create bookings right now? (Grace period included.) */
  async canTrade(tenantId: string): Promise<boolean> {
    if (await this.isLeadBased(tenantId)) return true;
    if (await this.franchiseWithoutPlan(tenantId)) return true;
    const sub = await this.prisma.tenantSubscription.findUnique({ where: { tenantId }, select: { status: true } });
    return !!sub && OPERATING.includes(sub.status);
  }

  /** A franchise pays a one-time joining fee, not a subscription: with no plan assigned, none is required. */
  private async franchiseWithoutPlan(tenantId: string): Promise<boolean> {
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { type: true, subscription: { select: { id: true } } } });
    return t?.type === 'FRANCHISE' && !t.subscription;
  }

  private async isLeadBased(tenantId: string): Promise<boolean> {
    return (await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { type: true } }))?.type === 'LEAD_BASED';
  }

  /** What the plan allows, checked before adding a branch or a person. */
  async assertRoom(tenantId: string, what: 'branch' | 'employee' | 'domain'): Promise<void> {
    const sub = await this.prisma.tenantSubscription.findUnique({ where: { tenantId }, include: { plan: true } });
    if (!sub) return; // Platform tenant, or a business not yet on a plan: nothing to enforce.
    const limits = entitlementsOf(sub.plan);
    const current = what === 'branch' ? await this.prisma.branch.count({ where: { tenantId, status: 'ACTIVE' } }) : what === 'domain' ? await this.prisma.tenantDomain.count({ where: { tenantId, kind: 'CUSTOM' } }) : await this.prisma.tenantMembership.count({ where: { tenantId, status: { in: ['ACTIVE', 'INVITED'] } } });
    const limit = what === 'branch' ? limits.maxBranches : what === 'domain' ? limits.maxDomains : limits.maxEmployees;
    if (!withinLimit(limit, current)) throw new AppError('CONFLICT', `Your ${sub.plan.name} plan allows ${limit} ${what === 'branch' ? 'branches' : what === 'domain' ? 'custom domains' : 'team members'}. Ask AnytymFly to upgrade your plan.`);
  }

  // -- invoices --------------------------------------------------------------------------------------------

  async listInvoices(filter: { tenantId?: string; status?: string }) {
    const rows = await this.prisma.tenantInvoice.findMany({ where: { tenantId: filter.tenantId, status: filter.status }, orderBy: { issuedAt: 'desc' }, take: 200 });
    const names = new Map((await this.prisma.tenant.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.tenantId))] } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
    return rows.map((r) => ({ ...r, tenantName: names.get(r.tenantId) ?? null }));
  }

  /** Creates the invoice for one period. Idempotent: a period is billed once. */
  private invoice(tx: Tx, sub: TenantSubscription, plan: SubscriptionPlan, start: Date, end: Date): Promise<TenantInvoice> {
    return this.issue(tx, { tenantId: sub.tenantId, subscriptionId: sub.id, kind: 'SUBSCRIPTION', start, end, subtotalPaise: sub.pricePaise, description: `${plan.name} plan, ${sub.interval.toLowerCase()}` });
  }

  /** The next gap-free invoice number for a year. Call inside the transaction that creates the invoice. */
  async nextInvoiceNumber(tx: Tx, year: number): Promise<string> {
    const [{ last }] = await tx.$queryRaw<Array<{ last: number }>>`INSERT INTO tenant_invoice_counters (year, last) VALUES (${year}, 1) ON CONFLICT (year) DO UPDATE SET last = tenant_invoice_counters.last + 1 RETURNING last`;
    return invoiceNumber(year, last);
  }

  /** One numbered, taxed invoice. A (subscription, kind, period) is invoiced once, however often this is called. */
  private async issue(tx: Tx, p: { tenantId: string; subscriptionId: string; kind: 'SUBSCRIPTION' | 'SETUP_FEE' | 'PLAN_CHANGE'; start: Date; end: Date; subtotalPaise: number; description: string }): Promise<TenantInvoice> {
    const existing = await tx.tenantInvoice.findUnique({ where: { subscriptionId_kind_periodStart: { subscriptionId: p.subscriptionId, kind: p.kind, periodStart: p.start } } });
    if (existing) return existing;
    const year = p.start.getUTCFullYear();
    const [{ last }] = await tx.$queryRaw<Array<{ last: number }>>`INSERT INTO tenant_invoice_counters (year, last) VALUES (${year}, 1) ON CONFLICT (year) DO UPDATE SET last = tenant_invoice_counters.last + 1 RETURNING last`;
    const tax = taxOn(p.subtotalPaise, this.cfg.TENANT_SUBSCRIPTION_GST_BPS);
    return tx.tenantInvoice.create({
      data: {
        id: uuid7(), tenantId: p.tenantId, number: invoiceNumber(year, last), kind: p.kind, subscriptionId: p.subscriptionId, periodStart: p.start, periodEnd: p.end,
        subtotalPaise: p.subtotalPaise, taxRateBps: this.cfg.TENANT_SUBSCRIPTION_GST_BPS, taxPaise: tax, totalPaise: p.subtotalPaise + tax,
        items: [{ description: p.description, from: p.start.toISOString().slice(0, 10), to: p.end.toISOString().slice(0, 10), amountPaise: p.subtotalPaise }],
      },
    });
  }

  private event(tx: Tx, e: { tenantId: string; subscriptionId?: string; kind: string; fromPlan?: string; toPlan?: string; detail?: Record<string, unknown>; createdBy?: string }) {
    return tx.subscriptionEvent.create({ data: { id: uuid7(), tenantId: e.tenantId, subscriptionId: e.subscriptionId, kind: e.kind, fromPlan: e.fromPlan, toPlan: e.toPlan, detail: (e.detail ?? {}) as Prisma.InputJsonValue, createdBy: e.createdBy } });
  }

  /**
   * Marks an invoice paid. From the wallet, the money moves through the ledger (and can be refused for lack of funds);
   * by bank transfer, finance records the reference. Either way the subscription then runs for the invoiced period.
   */
  async pay(actorId: string, invoiceId: string, how: { method: 'WALLET' | 'BANK_TRANSFER' | 'OTHER'; reference?: string }, scopeTenantId?: string): Promise<TenantInvoice> {
    const inv = await this.prisma.tenantInvoice.findFirst({ where: { id: invoiceId, ...(scopeTenantId ? { tenantId: scopeTenantId } : {}) } });
    if (!inv) throw new AppError('NOT_FOUND', 'Invoice not found');
    if (inv.status === 'PAID') return inv;
    if (inv.status !== 'ISSUED') throw new AppError('CONFLICT', 'This invoice is void');
    if (how.method !== 'WALLET' && !how.reference?.trim()) throw new AppError('VALIDATION_FAILED', 'Enter the payment reference');

    return this.prisma.inTransaction((tx) => this.settleInvoice(tx, inv, actorId, how));
  }

  /**
   * Marks an invoice paid inside the caller's transaction and sets the subscription in motion. The only place an invoice
   * becomes PAID, whoever collected the money (wallet, bank transfer, verified gateway payment).
   */
  async settleInvoice(tx: Tx, inv: TenantInvoice, actorId: string, how: { method: 'WALLET' | 'BANK_TRANSFER' | 'OTHER' | 'GATEWAY'; reference?: string }): Promise<TenantInvoice> {
    if (how.method === 'WALLET') await this.ledger.post({ tenantId: inv.tenantId, type: 'SUBSCRIPTION', amountPaise: -inv.totalPaise, reference: `invoice:${inv.id}`, invoiceId: inv.id, note: inv.number, createdBy: actorId }, tx);
    const { count } = await tx.tenantInvoice.updateMany({ where: { id: inv.id, status: 'ISSUED' }, data: { status: 'PAID', paidAt: new Date(), paymentMethod: how.method, paymentRef: how.reference?.trim() ?? null } });
    if (count === 1 && how.method !== 'WALLET' && how.method !== 'GATEWAY') await this.recordManualPayment(tx, inv, actorId, how);
    if (count === 1 && inv.subscriptionId) await this.afterPaid(tx, inv, actorId);
    await this.audit.record({ actorId, action: 'tenant.invoice.pay', entityType: 'TenantInvoice', entityId: inv.id, after: { method: how.method, number: inv.number } }, tx);
    return tx.tenantInvoice.findUniqueOrThrow({ where: { id: inv.id } });
  }

  /** A payment received outside the gateway still gets a payment record, so history and reports cover every route. */
  private async recordManualPayment(tx: Tx, inv: TenantInvoice, actorId: string, how: { method: string; reference?: string }): Promise<void> {
    const sub = inv.subscriptionId ? await tx.tenantSubscription.findUnique({ where: { id: inv.subscriptionId }, select: { status: true } }) : null;
    const type = paymentTypeForInvoice(inv.kind, sub?.status === 'PENDING' || sub?.status === 'TRIALING');
    if (!type) return;
    await tx.commercialPayment.upsert({
      where: { idempotencyKey: `invoice:${inv.id}:manual` },
      create: { id: uuid7(), tenantId: inv.tenantId, type, method: how.method === 'BANK_TRANSFER' ? 'BANK_TRANSFER' : 'MANUAL', status: 'SUCCEEDED', amountPaise: inv.totalPaise, reference: how.reference?.trim(), idempotencyKey: `invoice:${inv.id}:manual`, targetType: 'INVOICE', targetId: inv.id, invoiceId: inv.id, recordedBy: actorId, paidAt: new Date() },
      update: {},
    });
  }

  /** What a paid invoice sets in motion: activation, renewal, reactivation, or a plan change taking effect. */
  private async afterPaid(tx: Tx, inv: TenantInvoice, actorId: string): Promise<void> {
    const sub = await tx.tenantSubscription.findUnique({ where: { id: inv.subscriptionId! }, include: { plan: true } });
    if (!sub || sub.status === 'CANCELLED') return;
    const base = { tenantId: sub.tenantId, subscriptionId: sub.id, toPlan: sub.plan.code, createdBy: actorId };
    if (inv.kind === 'SETUP_FEE') {
      await this.event(tx, { ...base, kind: 'SETUP_FEE_PAID', detail: { invoice: inv.number } });
      const firstPending = await tx.tenantInvoice.count({ where: { subscriptionId: sub.id, kind: 'SUBSCRIPTION', status: 'ISSUED' } });
      if (sub.status === 'PENDING' && !firstPending) {
        await tx.tenantSubscription.update({ where: { id: sub.id }, data: { status: 'ACTIVE' } });
        await this.event(tx, { ...base, kind: 'ACTIVATED', detail: { after: 'setup fee' } });
      }
      return;
    }
    if (inv.kind === 'PLAN_CHANGE') {
      if (sub.pendingMode === 'ON_PAYMENT' && sub.pendingInvoiceId === inv.id) await this.applyPending(tx, sub.id, actorId);
      return;
    }
    const was = sub.status;
    const setupOpen = was === 'PENDING' && (await tx.tenantInvoice.count({ where: { subscriptionId: sub.id, kind: 'SETUP_FEE', status: 'ISSUED' } })) > 0;
    await tx.tenantSubscription.update({ where: { id: sub.id }, data: { status: setupOpen ? 'PENDING' : 'ACTIVE', pastDueSince: null, suspendedAt: null, currentPeriodStart: inv.periodStart, currentPeriodEnd: inv.periodEnd, trialEndsAt: null } });
    if (!setupOpen) await this.event(tx, { ...base, kind: was === 'SUSPENDED' ? 'REACTIVATED' : was === 'PENDING' || was === 'TRIALING' ? 'ACTIVATED' : 'RENEWED', detail: { invoice: inv.number, periodEnd: inv.periodEnd.toISOString().slice(0, 10) } });
  }

  // -- upgrade, downgrade ---------------------------------------------------------------------------------

  /** Months in one billing period, to compare plans on the same footing. */
  private perMonth(paise: number, interval: string): number {
    return paise / (interval === 'MONTHLY' ? 1 : interval === 'QUARTERLY' ? 3 : 12);
  }

  /**
   * Moves a live subscription to another plan. A dearer plan takes effect once the price difference for the rest of
   * the period is paid (nothing to pay = at once). A cheaper plan, or a new billing interval, takes effect at renewal,
   * and only if the business is still within the new plan's limits then.
   */
  async changePlan(actorId: string, tenantId: string, i: { planCode: string; interval?: Interval }, now = new Date()) {
    const sub = await this.prisma.tenantSubscription.findUnique({ where: { tenantId }, include: { plan: true } });
    if (!sub || !['ACTIVE', 'TRIALING'].includes(sub.status)) throw new AppError('CONFLICT', 'Only a live subscription can change plan');
    if (sub.pendingMode) throw new AppError('CONFLICT', 'A plan change is already waiting. Cancel it first.');
    const plan = await this.prisma.subscriptionPlan.findUnique({ where: { code: i.planCode.trim().toUpperCase() } });
    if (!plan || !plan.active) throw new AppError('NOT_FOUND', 'Plan not found');
    const interval = i.interval ?? (sub.interval as Interval);
    if (!(INTERVALS as readonly string[]).includes(interval)) throw new AppError('VALIDATION_FAILED', 'interval must be MONTHLY, QUARTERLY or ANNUAL');
    if (plan.id === sub.planId && interval === sub.interval) throw new AppError('CONFLICT', 'That is the plan you are already on');

    const newPrice = sub.waived ? 0 : priceFor(plan, interval);
    const upgrade = plan.id !== sub.planId && interval === sub.interval && this.perMonth(newPrice, interval) > this.perMonth(sub.pricePaise, sub.interval);
    const free = sub.waived && plan.id !== sub.planId && interval === sub.interval; // a waived subscription changes plan at no charge, now
    if (!upgrade && !free) {
      await this.assertFits(tenantId, plan);
      await this.prisma.inTransaction(async (tx) => {
        await tx.tenantSubscription.update({ where: { id: sub.id }, data: { pendingPlanId: plan.id, pendingInterval: interval, pendingMode: 'AT_RENEWAL' } });
        await this.event(tx, { tenantId, subscriptionId: sub.id, kind: 'CHANGE_SCHEDULED', fromPlan: sub.plan.code, toPlan: plan.code, detail: { interval, effective: sub.currentPeriodEnd.toISOString().slice(0, 10), mode: 'AT_RENEWAL' }, createdBy: actorId });
        await this.audit.record({ actorId, action: 'tenant.subscription.change_scheduled', entityType: 'Tenant', entityId: tenantId, after: { plan: plan.code, interval } }, tx);
      });
      return this.get(tenantId);
    }
    const due = free ? 0 : proratedUpgrade(sub.pricePaise, newPrice, sub.currentPeriodStart, sub.currentPeriodEnd, now);
    await this.prisma.inTransaction(async (tx) => {
      await tx.tenantSubscription.update({ where: { id: sub.id }, data: { pendingPlanId: plan.id, pendingInterval: interval, pendingMode: 'ON_PAYMENT' } });
      if (due === 0) {
        await this.applyPending(tx, sub.id, actorId);
      } else {
        const inv = await this.issue(tx, { tenantId, subscriptionId: sub.id, kind: 'PLAN_CHANGE', start: now, end: sub.currentPeriodEnd, subtotalPaise: due, description: `Upgrade ${sub.plan.name} to ${plan.name}, rest of the current period` });
        await tx.tenantSubscription.update({ where: { id: sub.id }, data: { pendingInvoiceId: inv.id } });
        await this.event(tx, { tenantId, subscriptionId: sub.id, kind: 'CHANGE_SCHEDULED', fromPlan: sub.plan.code, toPlan: plan.code, detail: { mode: 'ON_PAYMENT', invoice: inv.number, duePaise: due }, createdBy: actorId });
      }
      await this.audit.record({ actorId, action: 'tenant.subscription.upgrade', entityType: 'Tenant', entityId: tenantId, after: { plan: plan.code, duePaise: due } }, tx);
    });
    return this.get(tenantId);
  }

  async cancelPendingChange(actorId: string, tenantId: string) {
    const sub = await this.prisma.tenantSubscription.findUnique({ where: { tenantId }, include: { plan: true } });
    if (!sub?.pendingMode) throw new AppError('NOT_FOUND', 'No plan change is waiting');
    await this.prisma.inTransaction(async (tx) => {
      if (sub.pendingInvoiceId) await tx.tenantInvoice.updateMany({ where: { id: sub.pendingInvoiceId, status: 'ISSUED' }, data: { status: 'VOID' } });
      await tx.tenantSubscription.update({ where: { id: sub.id }, data: { pendingPlanId: null, pendingInterval: null, pendingMode: null, pendingInvoiceId: null } });
      await this.event(tx, { tenantId, subscriptionId: sub.id, kind: 'CHANGE_CANCELLED', fromPlan: sub.plan.code, createdBy: actorId });
    });
    return this.get(tenantId);
  }

  /** Puts the waiting plan change into effect. A downgrade the business no longer fits is dropped, not forced. */
  private async applyPending(tx: Tx, subscriptionId: string, actorId: string): Promise<void> {
    const sub = await tx.tenantSubscription.findUniqueOrThrow({ where: { id: subscriptionId }, include: { plan: true } });
    if (!sub.pendingPlanId || !sub.pendingInterval) return;
    const plan = await tx.subscriptionPlan.findUniqueOrThrow({ where: { id: sub.pendingPlanId } });
    const interval = sub.pendingInterval as Interval;
    const clear = { pendingPlanId: null, pendingInterval: null, pendingMode: null, pendingInvoiceId: null };
    const price = sub.waived ? 0 : priceFor(plan, interval);
    const up = this.perMonth(price, interval) > this.perMonth(sub.pricePaise, sub.interval);
    if (!up) {
      try { await this.assertFits(sub.tenantId, plan); } catch (e) {
        await tx.tenantSubscription.update({ where: { id: sub.id }, data: clear });
        await this.event(tx, { tenantId: sub.tenantId, subscriptionId: sub.id, kind: 'CHANGE_CANCELLED', fromPlan: sub.plan.code, toPlan: plan.code, detail: { reason: (e as Error).message }, createdBy: actorId });
        return;
      }
    }
    await tx.tenantSubscription.update({ where: { id: sub.id }, data: { ...clear, planId: plan.id, interval, pricePaise: price, gracePeriodDays: plan.gracePeriodDays } });
    await this.event(tx, { tenantId: sub.tenantId, subscriptionId: sub.id, kind: up ? 'UPGRADED' : 'DOWNGRADED', fromPlan: sub.plan.code, toPlan: plan.code, detail: { interval, pricePaise: price }, createdBy: actorId });
  }

  /** The business must already fit inside a plan's limits before it is moved onto it. */
  private async assertFits(tenantId: string, plan: SubscriptionPlan): Promise<void> {
    const lim = entitlementsOf(plan);
    const [branches, people, domains] = await Promise.all([
      this.prisma.branch.count({ where: { tenantId, status: 'ACTIVE' } }),
      this.prisma.tenantMembership.count({ where: { tenantId, status: { in: ['ACTIVE', 'INVITED'] } } }),
      this.prisma.tenantDomain.count({ where: { tenantId, kind: 'CUSTOM' } }),
    ]);
    const over = [
      !withinLimit(lim.maxBranches, branches - 1) && `${branches} branches (the ${plan.name} plan allows ${lim.maxBranches})`,
      !withinLimit(lim.maxEmployees, people - 1) && `${people} team members (the ${plan.name} plan allows ${lim.maxEmployees})`,
      !withinLimit(lim.maxDomains, domains - 1) && `${domains} custom domains (the ${plan.name} plan allows ${lim.maxDomains})`,
    ].filter(Boolean);
    if (over.length) throw new AppError('CONFLICT', `The business has ${over.join(' and ')}. Reduce them first, then change plan.`);
  }

  // -- renewal (scheduled daily) ---------------------------------------------------------------------------

  /**
   * Bills periods that have ended, collects from the wallet when it can, and moves unpaid businesses to PAST_DUE and,
   * after the grace period, suspends them. Safe to run any number of times: invoices and ledger postings are idempotent.
   */
  async renewDue(now = new Date()): Promise<{ invoiced: number; paid: number; pastDue: number; lapsed: number; cancelled: number }> {
    const out = { invoiced: 0, paid: 0, pastDue: 0, lapsed: 0, cancelled: 0 };
    const due = await this.prisma.tenantSubscription.findMany({ where: { status: { in: ['TRIALING', 'ACTIVE'] }, waived: false, currentPeriodEnd: { lte: now } }, include: { plan: true }, take: 500 });
    for (const sub of due) {
      try {
        if (sub.cancelAtPeriodEnd) {
          await this.prisma.inTransaction(async (tx) => {
            await tx.tenantSubscription.update({ where: { id: sub.id }, data: { status: 'CANCELLED' } });
            await this.event(tx, { tenantId: sub.tenantId, subscriptionId: sub.id, kind: 'CANCELLED', toPlan: sub.plan.code, detail: { reason: 'ended at period end' }, createdBy: SYSTEM_ACTOR_ID });
          });
          await this.lapse(sub.tenantId, 'Subscription ended');
          out.cancelled++;
          continue;
        }
        let live = sub;
        if (sub.pendingMode === 'AT_RENEWAL') {
          await this.prisma.inTransaction((tx) => this.applyPending(tx, sub.id, SYSTEM_ACTOR_ID));
          live = await this.prisma.tenantSubscription.findUniqueOrThrow({ where: { id: sub.id }, include: { plan: true } });
        }
        const start = live.currentPeriodEnd;
        const inv = await this.prisma.inTransaction((tx) => this.invoice(tx, live, live.plan, start, periodEnd(start, live.interval as Interval)));
        out.invoiced++;
        if (await this.tryWallet(inv)) out.paid++;
        else {
          await this.prisma.inTransaction(async (tx) => {
            await tx.tenantSubscription.update({ where: { id: sub.id }, data: { status: 'PAST_DUE', pastDueSince: now } });
            await this.event(tx, { tenantId: sub.tenantId, subscriptionId: sub.id, kind: 'PAST_DUE', toPlan: live.plan.code, detail: { invoice: inv.number, graceDays: live.gracePeriodDays ?? this.cfg.TENANT_PAST_DUE_GRACE_DAYS }, createdBy: SYSTEM_ACTOR_ID });
          });
          out.pastDue++;
        }
      } catch (err) {
        this.logger.error(`renewal failed for subscription ${sub.id}: ${(err as Error).message}`);
      }
    }

    const late = await this.prisma.tenantSubscription.findMany({ where: { status: 'PAST_DUE' }, take: 500 });
    // Suspended subscriptions are not retried every night; the wallet is tried once more when the business pays or tops up.
    for (const sub of late) {
      const unpaid = await this.prisma.tenantInvoice.findFirst({ where: { subscriptionId: sub.id, status: 'ISSUED' }, orderBy: { periodStart: 'asc' } });
      if (unpaid && (await this.tryWallet(unpaid))) {
        out.paid++;
        continue;
      }
      if (sub.pastDueSince && sub.pastDueSince.getTime() + (sub.gracePeriodDays ?? this.cfg.TENANT_PAST_DUE_GRACE_DAYS) * DAY <= now.getTime()) {
        // Access stops, data stays: the business is suspended, and paying the invoice brings the subscription back.
        await this.prisma.inTransaction(async (tx) => {
          await tx.tenantSubscription.update({ where: { id: sub.id }, data: { status: 'SUSPENDED', suspendedAt: now } });
          await this.event(tx, { tenantId: sub.tenantId, subscriptionId: sub.id, kind: 'SUSPENDED', detail: { reason: 'unpaid past the grace period' }, createdBy: SYSTEM_ACTOR_ID });
        });
        await this.lapse(sub.tenantId, 'Subscription unpaid');
        out.lapsed++;
      }
    }
    return out;
  }

  private async tryWallet(inv: TenantInvoice): Promise<boolean> {
    try {
      await this.pay(SYSTEM_ACTOR_ID, inv.id, { method: 'WALLET' });
      return true;
    } catch (err) {
      if (err instanceof AppError && err.message === 'Insufficient wallet balance') return false;
      throw err;
    }
  }

  private async lapse(tenantId: string, reason: string): Promise<void> {
    await this.prisma.inTransaction(async (tx) => {
      await this.outbox.publish(tx, { name: 'tenant.subscription_lapsed', payload: { tenantId, reason }, aggregateType: 'tenant', aggregateId: tenantId });
    });
  }
}
