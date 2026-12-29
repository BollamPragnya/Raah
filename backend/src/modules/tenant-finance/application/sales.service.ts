import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { categoryOf, paymentEnabled } from '../../../config/commerce';
import { AuditService } from '../../../common/audit/audit.service';
import { FieldCipher } from '../../../common/crypto/field-cipher';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { scopeWhere } from '../../../common/tenant/tenant-scope';
import { BookingFacade } from '../../booking';
import { CatalogueFacade, type CatalogueProductType } from '../../catalogue';
import { PaymentLinkService } from '../../payments';
import { TaxRatesService, tcsFor } from '../../pricing';
import type { CommissionBasis } from '../domain/commission';
import { MANUAL_SERVICE_CATEGORY_PREFIX, checkSellingPrice, commissionBpsFor, computeEarnings, markupFromRule, wholeRupees } from '../domain/finance';
import { CommissionRulesService } from './commission-rules.service';
import { EarningsService } from './earnings.service';
import { SubscriptionsService } from './subscriptions.service';
import { TermsService } from './terms.service';

/** A price already fixed elsewhere (a quotation): used as-is instead of working it out from the business's terms. */
export interface PresetSale {
  title: string;
  international: boolean;
  basePaise: number;
  sellingPaise: number;
  commissionBps: number;
  markupShareBps: number;
  maxMarkupBps: number;
  earnings: ReturnType<typeof computeEarnings>;
  /** The commission rule it was priced under (frozen on the booking). */
  rule?: { ruleId: string | null; kind: 'PERCENT' | 'FIXED'; fixedPaise: number | null; basis: CommissionBasis; eligiblePaise: number; settlementDelayDays: number | null };
  /** Runs inside the booking's transaction (the pricing snapshot, the quotation's status). */
  after?: (tx: Tx, bookingId: string, ctx: { tcsPaise: number }) => Promise<void>;
}

export interface SaleInput {
  customerId: string;
  /** SERVICE = a service with no catalogue (bus, cabs...): productId is then the service key. */
  productType: 'PACKAGE' | 'EXPERIENCE' | 'CRUISE' | 'SERVICE';
  productId: string;
  /** What the business typed in for a SERVICE (route, vehicle...), kept on the booking line. */
  details?: Record<string, unknown>;
  travelFrom: string;
  travelTo?: string;
  adults: number;
  children?: number;
  /** What the customer pays for the trip, GST included, whole rupees. Omitted = platform price + the business's default markup. */
  sellingPricePaise?: number;
  advancePercent?: number;
  pan?: string;
  leadId?: string;
  sendAdvanceLink?: boolean;
}

const DAY = 86_400_000;
const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const CATALOGUE: Record<string, CatalogueProductType> = { PACKAGE: 'PACKAGE', EXPERIENCE: 'EXPERIENCE', CRUISE: 'CRUISE' };

/**
 * A franchise / white-label employee sells a catalogue trip through the shared booking engine. The platform price is
 * the floor; the business adds its markup on top; the commission record is written in the same transaction as the
 * booking, so a sale never exists without its earnings split.
 */
@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingFacade,
    private readonly links: PaymentLinkService,
    private readonly catalogue: CatalogueFacade,
    private readonly taxRates: TaxRatesService,
    private readonly cipher: FieldCipher,
    private readonly subs: SubscriptionsService,
    private readonly terms: TermsService,
    private readonly commissionRules: CommissionRulesService,
    private readonly earnings: EarningsService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** What a sale would cost the customer and earn the business, without creating anything. */
  async quote(t: TenantContext, i: SaleInput) {
    this.assertNotLeadBased(t);
    const p = await this.price(t, i);
    return { title: p.title, base: p.basePaise, markup: p.earnings.markupPaise, selling: p.sellingPaise, international: p.international, commissionBps: p.commissionBps, commissionRule: p.rule ? { kind: p.rule.kind, fixedPaise: p.rule.fixedPaise, basis: p.rule.basis, eligiblePaise: p.rule.eligiblePaise } : undefined, markupShareBps: p.markupShareBps, commission: p.earnings.commissionPaise, markupShare: p.earnings.markupSharePaise, yourEarning: p.earnings.earningPaise, maxMarkup: Math.round((p.basePaise * p.maxMarkupBps) / 10_000) };
  }

  async create(t: TenantContext, i: SaleInput, preset?: PresetSale) {
    // Lead-based partners price through quotations (AnytymFly's price + their own markup), not through a commission rate.
    if (!preset) this.assertNotLeadBased(t);
    if (!(await this.subs.canTrade(t.tenantId))) throw new AppError('FORBIDDEN', 'Your subscription is not active. Contact AnytymFly to continue selling.');
    const customer = await this.customerFor(t, i.customerId);
    const p = preset ?? (await this.price(t, i));
    // Sales that carry no commission rule (service bookings, quotations) still honour the business's payout delay.
    const rule = p.rule ?? { ruleId: null, kind: 'PERCENT' as const, fixedPaise: null, basis: 'PARTNER_PRICE' as const, eligiblePaise: p.basePaise, settlementDelayDays: (await this.terms.get(t.tenantId)).payoutDelayDays };

    // TCS on international packages, exactly as AnytymFly's own consultants collect it.
    let panEnc: string | undefined;
    let tcsPaise = 0;
    if (p.international) {
      const pan = i.pan?.trim().toUpperCase();
      if (!pan || !PAN.test(pan)) throw new AppError('VALIDATION_FAILED', "Enter the lead traveller's PAN (e.g. ABCDE1234F): it is required for TCS on international packages");
      panEnc = await this.cipher.encrypt(pan);
      const r = await this.taxRates.tcsRates();
      tcsPaise = Math.ceil(tcsFor(p.sellingPaise, r.lowBps, { thresholdPaise: r.thresholdPaise, highBps: r.highBps, consumedPaise: 0 }, 0) / 100) * 100;
    }
    const totalPaise = p.sellingPaise + tcsPaise;
    const start = new Date(`${i.travelFrom}T00:00:00Z`);
    const end = i.travelTo ? new Date(`${i.travelTo}T00:00:00Z`) : undefined;
    const pct = i.advancePercent ?? this.cfg.TOKEN_PAYMENT_BPS / 100;
    if (pct < this.cfg.ADVANCE_MIN_PERCENT || pct > this.cfg.ADVANCE_MAX_PERCENT) throw new AppError('VALIDATION_FAILED', `The advance must be between ${this.cfg.ADVANCE_MIN_PERCENT}% and ${this.cfg.ADVANCE_MAX_PERCENT}%`);
    const insideBalanceWindow = start.getTime() - this.cfg.BALANCE_DUE_DAYS_BEFORE_TRIP * DAY <= Date.now();
    const advancePaise = insideBalanceWindow ? totalPaise : Math.min(totalPaise, Math.ceil((totalPaise * pct) / 100 / 100) * 100);
    const branchId = customer.branchId ?? t.branchId ?? undefined;

    const { bookingId, ref } = await this.bookings.createConsultantBooking({
      userId: customer.userId,
      contact: { phone: customer.phone ?? '', email: customer.email },
      category: i.productType === 'SERVICE' ? `${MANUAL_SERVICE_CATEGORY_PREFIX}${i.productId}` : categoryOf(i.productType)!,
      item: { productType: i.productType, productId: i.productId, title: p.title, adults: i.adults, children: i.children ?? 0, meta: { travelFrom: i.travelFrom, travelTo: i.travelTo ?? null, soldBy: 'tenant', ...(i.details ? { details: i.details } : {}) } },
      pricePaise: p.sellingPaise,
      gstRateBps: await this.taxRates.gstRateBps(i.productType),
      tcsPaise,
      advancePaise,
      listPricePaise: p.basePaise,
      priceApproval: 'APPROVED', // the floor is enforced above, so no manager approval is involved
      tripStartDate: start,
      tripEndDate: end,
      panEnc,
      actorId: t.userId,
      tenantId: t.tenantId,
      branchId,
      afterCreate: async (tx, id) => {
        await this.earnings.record(tx, { tenantId: t.tenantId, bookingId: id, service: i.productType === 'SERVICE' ? i.productId : i.productType, basePaise: p.basePaise, sellingPaise: p.sellingPaise, commissionBps: p.commissionBps, markupShareBps: p.markupShareBps, earnings: p.earnings, rule });
        if (preset?.after) await preset.after(tx, id, { tcsPaise });
        if (i.leadId) {
          const lead = await tx.tenantLead.findFirst({ where: { id: i.leadId, ...(scopeWhere(t, 'assigneeId') as Prisma.TenantLeadWhereInput) } });
          if (lead && ['NEW', 'ASSIGNED', 'CONTACTED', 'FOLLOW_UP', 'INTERESTED', 'QUOTATION_SENT'].includes(lead.status)) {
            await tx.tenantLead.update({ where: { id: lead.id, tenantId: t.tenantId }, data: { status: 'CONVERTED', bookingId: id, customerId: customer.id, closedAt: new Date() } });
            await tx.tenantLeadActivity.create({ data: { id: uuid7(), tenantId: t.tenantId, leadId: lead.id, actorId: t.userId, kind: 'CONVERTED', meta: { bookingId: id, ref: undefined } } });
          }
        }
      },
    });
    await this.audit.record({ actorId: t.userId, action: 'tenant.booking.create', entityType: 'booking', entityId: bookingId, after: { tenantId: t.tenantId, ref, sellingPaise: p.sellingPaise, basePaise: p.basePaise, tcsPaise } });
    const link = i.sendAdvanceLink ? await this.links.sendForTenant(t.tenantId, t.userId, ref, insideBalanceWindow ? 'FULL' : 'ADVANCE') : undefined;
    return { bookingId, ref, totalPaise, tcsPaise, advancePaise, basePaise: p.basePaise, sellingPaise: p.sellingPaise, yourEarningPaise: p.earnings.earningPaise, fullPayment: insideBalanceWindow, link };
  }

  /**
   * A service the business sources itself (bus, cab, self-drive, flight, hotel): it types in what the service costs it and
   * what the customer pays. AnytymFly takes no commission on the cost; it keeps its share of the markup, as on any sale.
   */
  /** The business sends (or re-sends) the payment link for its own booking. */
  async sendLink(t: TenantContext, ref: string, kind: 'ADVANCE' | 'BALANCE') {
    const b = await this.prisma.booking.findFirst({ where: { ref: ref.toUpperCase(), ...(scopeWhere(t, 'createdBy') as Prisma.BookingWhereInput) }, select: { ref: true } });
    if (!b) throw new AppError('NOT_FOUND', 'Booking not found');
    return this.links.sendForTenant(t.tenantId, t.userId, b.ref, kind);
  }

  // -- helpers ---------------------------------------------------------------------------------------------

  private assertNotLeadBased(t: TenantContext): void {
    if (t.tenantType === 'LEAD_BASED') throw new AppError('FORBIDDEN', 'Create a quotation first, then convert it to a booking.');
  }

  private async customerFor(t: TenantContext, id: string) {
    const c = await this.prisma.tenantCustomer.findFirst({ where: { id, ...(scopeWhere(t, 'ownerId') as Prisma.TenantCustomerWhereInput) } });
    if (!c) throw new AppError('NOT_FOUND', 'Customer not found');
    if (!c.phone && !c.email) throw new AppError('VALIDATION_FAILED', 'The customer needs a phone number or an email');
    return c;
  }

  private async price(t: TenantContext, i: SaleInput) {
    const category = categoryOf(i.productType);
    if (!category || !paymentEnabled(this.cfg).has(category)) throw new AppError('CONFLICT', `Online payment is not enabled for ${category ?? i.productType}`);
    const adults = i.adults;
    const children = i.children ?? 0;
    if (!Number.isInteger(adults) || !Number.isInteger(children) || adults < 1 || children < 0 || adults + children > 50) throw new AppError('VALIDATION_FAILED', 'Between 1 and 50 travellers');
    const start = new Date(`${i.travelFrom}T00:00:00Z`);
    if (Number.isNaN(start.getTime()) || start.getTime() < Date.now() - DAY) throw new AppError('VALIDATION_FAILED', 'The travel date must be in the future');
    if (i.travelTo && new Date(`${i.travelTo}T00:00:00Z`) < start) throw new AppError('VALIDATION_FAILED', 'The return date is before the travel date');

    await this.subs.assertService(t.tenantId, i.productType);
    const product = await this.catalogue.requireProduct(CATALOGUE[i.productType]!, i.productId);
    const basePaise = wholeRupees(Math.round(product.basePricePaise * (adults + (children * this.cfg.CHILD_PRICE_BPS) / 10_000)));
    const terms = await this.terms.get(t.tenantId);
    const sellingPaise = i.sellingPricePaise ?? basePaise + markupFromRule(basePaise, await this.terms.ruleFor(t.tenantId, i.productType));
    const check = checkSellingPrice(basePaise, sellingPaise, terms.maxMarkupBps);
    if (!check.ok) {
      const why = { BELOW_BASE: 'The price cannot be below the AnytymFly price for this trip', ABOVE_MAX_MARKUP: `Your markup is above the ${terms.maxMarkupBps / 100}% your business is allowed`, NOT_WHOLE_RUPEES: 'Enter the price in whole rupees' }[check.reason];
      throw new AppError('VALIDATION_FAILED', why);
    }
    // The commission rule in force today decides what is earned; the booking keeps it even if the rule changes later.
    const resolved = await this.commissionRules.resolve(t.tenantId, i.productType);
    const calc = this.commissionRules.apply(resolved, basePaise, sellingPaise);
    const commissionBps = resolved.kind === 'PERCENT' ? resolved.valueBps : 0;
    const earnings = computeEarnings({ basePaise, sellingPaise, commissionBps, markupShareBps: terms.markupShareBps, commissionFixedPaise: resolved.kind === 'FIXED' ? (resolved.fixedPaise ?? 0) : undefined, commissionBasisPaise: calc.eligiblePaise });
    const rule = { ruleId: resolved.ruleId, kind: resolved.kind, fixedPaise: resolved.fixedPaise, basis: resolved.basis, eligiblePaise: calc.eligiblePaise, settlementDelayDays: resolved.settlementDelayDays ?? terms.payoutDelayDays };
    return { title: product.title, international: product.isInternational, basePaise, sellingPaise, commissionBps, markupShareBps: terms.markupShareBps, maxMarkupBps: terms.maxMarkupBps, earnings, rule };
  }
}
