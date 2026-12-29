import { timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { Tx } from '../../../common/prisma/prisma.service';
import { SiteAttributionRegistry, type AttributionPlan, type SiteAttributor, type SiteOwner } from '../../../common/tenant/site-attribution';
import { CommissionRulesService, EarningsService, SubscriptionsService, TermsService, computeEarnings } from '../../tenant-finance';
import { DomainsService } from './domains.service';

const same = (a: string | undefined, b: string | undefined): boolean => {
  if (!a || !b) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** The storefront service each sellable product type belongs to (keys from Services & access). Other types are not restricted. */
const SERVICE_OF: Record<string, string> = { PACKAGE: 'holidays', EXPERIENCE: 'experiences', CRUISE: 'cruises', CRUISE_SAILING: 'cruises', FLIGHT: 'flights', HOTEL: 'hotels', ROOM_TYPE: 'hotels', EVENT: 'events' };
const RULE_SERVICE: Record<string, string> = { PACKAGE: 'PACKAGE', EXPERIENCE: 'EXPERIENCE', CRUISE: 'CRUISE', FLIGHT: 'FLIGHT', HOTEL: 'HOTEL' };

/**
 * Decides which business a website booking belongs to. The business is never taken from the client: the storefront
 * server states the host it served, vouches for it with a shared secret, and the API resolves that host to an active
 * business itself. The result is written onto the booking in the same transaction that creates it, so it survives the
 * payment redirect, the gateway webhook and every later page load without any cookie or query string.
 */
@Injectable()
export class SiteAttributionService implements SiteAttributor, OnModuleInit {
  private readonly logger = new Logger(SiteAttributionService.name);

  constructor(
    private readonly registry: SiteAttributionRegistry,
    private readonly domains: DomainsService,
    private readonly subs: SubscriptionsService,
    private readonly commissionRules: CommissionRulesService,
    private readonly terms: TermsService,
    private readonly earnings: EarningsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async resolve(host: string | undefined, secret: string | undefined): Promise<SiteOwner | null> {
    if (!host) return null;
    if (!this.cfg.TENANT_SITE_SECRET || !same(secret, this.cfg.TENANT_SITE_SECRET)) {
      // Anyone can send a header. Without the storefront's secret the claim counts for nothing: the booking is AnytymFly's own.
      this.logger.warn(`ignored an unvouched site claim for "${host.slice(0, 80)}"`);
      return null;
    }
    const site = await this.domains.resolve(host);
    if (!site) throw new AppError('NOT_FOUND', 'This website is not taking bookings right now.');
    const t = await this.domains.tenantType(site.tenantId);
    return { tenantId: site.tenantId, tenantType: t, hostname: site.hostname, services: await this.subs.allowedServices(site.tenantId) };
  }

  async prepare(owner: SiteOwner, sale: { productTypes: string[]; totalPaise: number; tcsPaise: number }): Promise<AttributionPlan> {
    if (!(await this.subs.canTrade(owner.tenantId))) throw new AppError('FORBIDDEN', 'This website cannot take bookings right now.');
    for (const type of sale.productTypes) {
      const service = SERVICE_OF[type];
      if (service && owner.services && !owner.services.includes(service)) throw new AppError('FORBIDDEN', 'This website does not offer that service.');
    }
    const first = sale.productTypes[0] ?? 'PACKAGE';
    const serviceKey = RULE_SERVICE[first] ?? first.toLowerCase();
    // The customer pays AnytymFly's own price on a storefront; the business earns its commission under the rule in force today.
    const sellingPaise = sale.totalPaise - sale.tcsPaise;
    const resolved = await this.commissionRules.resolve(owner.tenantId, serviceKey);
    const calc = this.commissionRules.apply(resolved, sellingPaise, sellingPaise);
    const terms = await this.terms.get(owner.tenantId);
    const commissionBps = resolved.kind === 'PERCENT' ? resolved.valueBps : 0;
    const earnings = computeEarnings({ basePaise: sellingPaise, sellingPaise, commissionBps, markupShareBps: 0, commissionFixedPaise: resolved.kind === 'FIXED' ? (resolved.fixedPaise ?? 0) : undefined, commissionBasisPaise: calc.eligiblePaise });
    return { owner, serviceKey, basePaise: sellingPaise, sellingPaise, commissionBps, earnings, rule: { ruleId: resolved.ruleId, kind: resolved.kind, fixedPaise: resolved.fixedPaise, basis: resolved.basis, eligiblePaise: calc.eligiblePaise, settlementDelayDays: resolved.settlementDelayDays ?? terms.payoutDelayDays } };
  }

  async record(tx: Tx, plan: AttributionPlan, booking: { id: string; userId: string }, contact: { name?: string; phone?: string; email?: string }): Promise<void> {
    const tenantId = plan.owner.tenantId;
    await tx.booking.update({ where: { id: booking.id }, data: { tenantId } });
    await tx.bookingAttribution.create({ data: { id: uuid7(), bookingId: booking.id, tenantId, hostname: plan.owner.hostname } });
    // The business can see and look after the customer who booked on its website.
    await tx.tenantCustomer.upsert({
      where: { tenantId_userId: { tenantId, userId: booking.userId } },
      create: { id: uuid7(), tenantId, userId: booking.userId, name: contact.name?.trim() || 'Website customer', phone: contact.phone, email: contact.email?.toLowerCase(), source: 'WEBSITE', consentAt: null },
      update: {},
    });
    await this.earnings.record(tx, { tenantId, bookingId: booking.id, service: plan.serviceKey, basePaise: plan.basePaise, sellingPaise: plan.sellingPaise, commissionBps: plan.commissionBps, markupShareBps: 0, earnings: plan.earnings, rule: plan.rule });
  }
}
