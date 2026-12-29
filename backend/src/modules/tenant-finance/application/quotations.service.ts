import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { scopeWhere } from '../../../common/tenant/tenant-scope';
import { computeEarnings } from '../domain/finance';
import { BrandingService } from './branding.service';
import { FeaturesService } from './features.service';
import { PartnerPricingService, TripInput } from './partner-pricing.service';
import { SalesService } from './sales.service';

export interface QuotationInput extends TripInput {
  customerId?: string;
  leadId?: string;
  travelFrom: string;
  travelTo?: string;
  partnerMarkupPaise?: number;
  discountPaise?: number;
  notes?: string;
}

export interface ConvertInput {
  customerId?: string;
  advancePercent?: number;
  pan?: string;
  sendAdvanceLink?: boolean;
}

const DAY = 86_400_000;
const DEFAULT_VALID_DAYS = 7;
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const number = (): string => {
  let tail = '';
  for (let i = 0; i < 6; i++) tail += ALPHABET[randomInt(ALPHABET.length)];
  return `Q-${String(new Date().getUTCFullYear()).slice(-2)}-${tail}`;
};

type Row = Awaited<ReturnType<PrismaService['partnerQuotation']['findFirstOrThrow']>>;

/** What the partner sees: the price build-up, and whether the quotation can still be used. */
const view = (q: Row) => ({
  id: q.id, number: q.number, status: q.status === 'SENT' && q.validUntil && q.validUntil < new Date() ? 'EXPIRED' : q.status,
  customerId: q.customerId, leadId: q.leadId, productType: q.productType, productId: q.productId, title: q.title,
  adults: q.adults, children: q.children, travelFrom: q.travelFrom, travelTo: q.travelTo, international: q.international,
  pricing: { supplierBasePaise: q.supplierBasePaise, anytymflyMarkupPaise: q.anytymflyMarkupPaise, partnerPricePaise: q.partnerPricePaise, partnerMarkupPaise: q.partnerMarkupPaise, discountPaise: q.discountPaise, customerPricePaise: q.customerPricePaise, taxPaise: q.taxPaise, gstBps: q.gstBps, yourMarginPaise: q.partnerMarkupPaise - q.discountPaise },
  brand: q.brand ?? null,
  validUntil: q.validUntil, sentAt: q.sentAt, bookingId: q.bookingId, notes: q.notes, createdAt: q.createdAt,
});

/**
 * Quotations for lead-based partners. The price is worked out once and frozen on the quotation: a later change to
 * AnytymFly's markup or the partner's limits never alters a quotation that already exists.
 */
@Injectable()
export class QuotationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PartnerPricingService,
    private readonly features: FeaturesService,
    private readonly sales: SalesService,
    private readonly branding: BrandingService,
    private readonly audit: AuditService,
  ) {}

  private where(t: TenantContext, extra: Prisma.PartnerQuotationWhereInput = {}): Prisma.PartnerQuotationWhereInput {
    return { ...(scopeWhere(t, 'createdBy') as Prisma.PartnerQuotationWhereInput), ...extra };
  }

  /** Price a trip without saving anything: the partner's live calculator. */
  async preview(t: TenantContext, i: QuotationInput) {
    await this.ready(t);
    const p = await this.pricing.price(t.tenantId, i, { partnerMarkupPaise: i.partnerMarkupPaise, discountPaise: i.discountPaise });
    return { title: p.title, international: p.international, ...this.numbers(p), anytymflyGrossMarginPaise: p.anytymflyGrossMarginPaise, partnerGrossMarginPaise: p.partnerGrossMarginPaise, supplierPaymentPaise: p.supplierPaymentPaise, gstBps: p.gstBps, allowedMarkup: p.allowedMarkup };
  }

  async create(t: TenantContext, i: QuotationInput) {
    await this.ready(t);
    this.checkDates(i);
    const { customerId, branchId } = await this.checkCustomer(t, i.customerId);
    const leadId = await this.checkLead(t, i.leadId);
    const p = await this.pricing.price(t.tenantId, i, { partnerMarkupPaise: i.partnerMarkupPaise, discountPaise: i.discountPaise });
    const brand = await this.branding.documentBrand(t.tenantId);
    for (let attempt = 0; ; attempt++) {
      try {
        const q = await this.prisma.partnerQuotation.create({
          data: { id: uuid7(), tenantId: t.tenantId, branchId: branchId ?? t.branchId ?? null, number: number(), customerId, leadId, productType: i.productType, productId: i.productId, title: p.title, adults: i.adults, children: i.children ?? 0, travelFrom: new Date(`${i.travelFrom}T00:00:00Z`), travelTo: i.travelTo ? new Date(`${i.travelTo}T00:00:00Z`) : null, international: p.international, ...this.numbers(p), gstBps: p.gstBps, pricing: p.rules as Prisma.InputJsonValue, brand: brand as unknown as Prisma.InputJsonValue, notes: i.notes?.trim() || null, createdBy: t.userId },
        });
        await this.audit.record({ actorId: t.userId, action: 'partner.quotation.create', entityType: 'PartnerQuotation', entityId: q.id, after: { tenantId: t.tenantId, number: q.number, customerPricePaise: q.customerPricePaise } });
        return view(q);
      } catch (err) {
        if ((err as { code?: string }).code === 'P2002' && attempt < 3) continue;
        throw err;
      }
    }
  }

  /** Re-prices a DRAFT (a different markup, discount, party size or date). A sent quotation is frozen. */
  async update(t: TenantContext, id: string, patch: Partial<QuotationInput>) {
    await this.ready(t);
    const q = await this.mustSee(t, id);
    if (q.status !== 'DRAFT') throw new AppError('CONFLICT', 'A quotation that has been sent cannot be changed. Cancel it and create a new one.');
    const trip = { productType: q.productType as TripInput['productType'], productId: q.productId, adults: patch.adults ?? q.adults, children: patch.children ?? q.children };
    const travelFrom = patch.travelFrom ?? q.travelFrom.toISOString().slice(0, 10);
    const travelTo = patch.travelTo ?? q.travelTo?.toISOString().slice(0, 10);
    this.checkDates({ ...trip, travelFrom, travelTo });
    const p = await this.pricing.price(t.tenantId, trip, { partnerMarkupPaise: patch.partnerMarkupPaise ?? q.partnerMarkupPaise, discountPaise: patch.discountPaise ?? q.discountPaise });
    const updated = await this.prisma.partnerQuotation.update({
      where: { id: q.id, tenantId: t.tenantId },
      data: { adults: trip.adults, children: trip.children, travelFrom: new Date(`${travelFrom}T00:00:00Z`), travelTo: travelTo ? new Date(`${travelTo}T00:00:00Z`) : null, ...this.numbers(p), gstBps: p.gstBps, pricing: p.rules as Prisma.InputJsonValue, notes: patch.notes === undefined ? undefined : patch.notes.trim() || null },
    });
    await this.audit.record({ actorId: t.userId, action: 'partner.quotation.update', entityType: 'PartnerQuotation', entityId: id, after: { customerPricePaise: updated.customerPricePaise } });
    return view(updated);
  }

  async list(t: TenantContext, q: { status?: string; search?: string; page?: number; pageSize?: number }) {
    await this.ready(t);
    const pageSize = Math.min(Math.max(q.pageSize ?? 25, 1), 100);
    const skip = (Math.max(q.page ?? 1, 1) - 1) * pageSize;
    const s = q.search?.trim();
    const where = this.where(t, { ...(q.status && q.status !== 'EXPIRED' ? { status: q.status } : {}), ...(q.status === 'EXPIRED' ? { status: 'SENT', validUntil: { lt: new Date() } } : {}), ...(s ? { OR: [{ number: { contains: s.toUpperCase() } }, { title: { contains: s, mode: 'insensitive' } }] } : {}) });
    const [rows, total] = await Promise.all([this.prisma.partnerQuotation.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: pageSize }), this.prisma.partnerQuotation.count({ where })]);
    const customers = await this.prisma.tenantCustomer.findMany({ where: { tenantId: t.tenantId, id: { in: rows.map((r) => r.customerId).filter((x): x is string => !!x) } }, select: { id: true, name: true } });
    return { items: rows.map((r) => ({ ...view(r), customerName: customers.find((c) => c.id === r.customerId)?.name ?? null })), total, page: skip / pageSize + 1, pageSize };
  }

  async get(t: TenantContext, id: string) {
    await this.ready(t);
    const q = await this.mustSee(t, id);
    const customer = q.customerId ? await this.prisma.tenantCustomer.findFirst({ where: { id: q.customerId, tenantId: t.tenantId }, select: { id: true, name: true, phone: true } }) : null;
    return { ...view(q), customer };
  }

  async send(t: TenantContext, id: string, validDays = DEFAULT_VALID_DAYS) {
    await this.ready(t);
    const q = await this.mustSee(t, id);
    if (q.status !== 'DRAFT') throw new AppError('CONFLICT', 'Only a draft can be sent');
    const days = Math.min(Math.max(Math.round(validDays), 1), 60);
    const { count } = await this.prisma.partnerQuotation.updateMany({ where: { id, tenantId: t.tenantId, status: 'DRAFT' }, data: { status: 'SENT', sentAt: new Date(), validUntil: new Date(Date.now() + days * DAY), brand: (await this.branding.documentBrand(t.tenantId)) as unknown as Prisma.InputJsonValue } });
    if (count !== 1) throw new AppError('CONFLICT', 'Someone else just changed this quotation');
    await this.audit.record({ actorId: t.userId, action: 'partner.quotation.send', entityType: 'PartnerQuotation', entityId: id, after: { days } });
    return view(await this.mustSee(t, id));
  }

  async cancel(t: TenantContext, id: string) {
    await this.ready(t);
    const q = await this.mustSee(t, id);
    if (!['DRAFT', 'SENT'].includes(q.status)) throw new AppError('CONFLICT', 'This quotation can no longer be cancelled');
    await this.prisma.partnerQuotation.updateMany({ where: { id, tenantId: t.tenantId, status: { in: ['DRAFT', 'SENT'] } }, data: { status: 'CANCELLED' } });
    await this.audit.record({ actorId: t.userId, action: 'partner.quotation.cancel', entityType: 'PartnerQuotation', entityId: id });
    return view(await this.mustSee(t, id));
  }

  /**
   * Turns a quotation into a booking at exactly the quoted price. The pricing snapshot, the partner's commission record,
   * the quotation's CONVERTED status and the lead's conversion are written in the booking's own transaction.
   * If AnytymFly's price for the trip has gone UP since the quotation, it must be re-quoted.
   */
  async convert(t: TenantContext, id: string, opts: ConvertInput) {
    await this.ready(t);
    const q = await this.mustSee(t, id);
    if (!['DRAFT', 'SENT'].includes(q.status)) throw new AppError('CONFLICT', q.status === 'CONVERTED' ? 'This quotation is already a booking' : 'This quotation can no longer be used');
    if (q.validUntil && q.validUntil < new Date()) throw new AppError('CONFLICT', 'This quotation has expired. Create a new one.');
    const customerId = opts.customerId ?? q.customerId;
    if (!customerId) throw new AppError('VALIDATION_FAILED', 'Choose the customer this booking is for');

    const trip = { productType: q.productType as TripInput['productType'], productId: q.productId, adults: q.adults, children: q.children };
    const now = await this.pricing.price(t.tenantId, trip, { partnerMarkupPaise: undefined });
    if (now.partnerPricePaise > q.partnerPricePaise) throw new AppError('CONFLICT', "AnytymFly's price for this trip has gone up since you made this quotation. Create a new quotation.");

    const earnings = computeEarnings({ basePaise: q.partnerPricePaise, sellingPaise: q.customerPricePaise, commissionBps: 0, markupShareBps: 0 });
    const result = await this.sales.create(
      t,
      { customerId, productType: trip.productType, productId: q.productId, travelFrom: q.travelFrom.toISOString().slice(0, 10), travelTo: q.travelTo?.toISOString().slice(0, 10), adults: q.adults, children: q.children, advancePercent: opts.advancePercent, pan: opts.pan, leadId: q.leadId ?? undefined, sendAdvanceLink: opts.sendAdvanceLink },
      {
        title: q.title, international: q.international, basePaise: q.partnerPricePaise, sellingPaise: q.customerPricePaise, commissionBps: 0, markupShareBps: 0, maxMarkupBps: 0, earnings,
        after: async (tx, bookingId, { tcsPaise }) => {
          await tx.bookingPricingBreakdown.create({
            data: { id: uuid7(), bookingId, tenantId: t.tenantId, quotationId: q.id, model: 'LEAD_BASED_COMMISSION', supplierBasePaise: q.supplierBasePaise, anytymflyMarkupPaise: q.anytymflyMarkupPaise, partnerPricePaise: q.partnerPricePaise, partnerMarkupPaise: q.partnerMarkupPaise, discountPaise: q.discountPaise, customerPricePaise: q.customerPricePaise, taxPaise: q.taxPaise, gstBps: q.gstBps, tcsPaise, rules: q.pricing as Prisma.InputJsonValue, createdBy: t.userId },
          });
          // Compare-and-set: two people converting the same quotation cannot both succeed (the loser rolls the whole booking back).
          const { count } = await tx.partnerQuotation.updateMany({ where: { id: q.id, tenantId: t.tenantId, status: { in: ['DRAFT', 'SENT'] } }, data: { status: 'CONVERTED', bookingId } });
          if (count !== 1) throw new AppError('CONFLICT', 'This quotation was just converted');
        },
      },
    );
    return { ...result, quotationNumber: q.number };
  }

  // -- helpers ---------------------------------------------------------------------------------------------

  private async ready(t: TenantContext): Promise<void> {
    await this.features.assert(t.tenantId, 'quotations');
  }

  private async mustSee(t: TenantContext, id: string): Promise<Row> {
    const q = await this.prisma.partnerQuotation.findFirst({ where: this.where(t, { id }) });
    if (!q) throw new AppError('NOT_FOUND', 'Quotation not found');
    return q;
  }

  private numbers(p: { supplierBasePaise: number; anytymflyMarkupPaise: number; partnerPricePaise: number; partnerMarkupPaise: number; discountPaise: number; customerPricePaise: number; taxPaise: number }) {
    return { supplierBasePaise: p.supplierBasePaise, anytymflyMarkupPaise: p.anytymflyMarkupPaise, partnerPricePaise: p.partnerPricePaise, partnerMarkupPaise: p.partnerMarkupPaise, discountPaise: p.discountPaise, customerPricePaise: p.customerPricePaise, taxPaise: p.taxPaise };
  }

  private checkDates(i: { travelFrom: string; travelTo?: string }): void {
    const start = new Date(`${i.travelFrom}T00:00:00Z`);
    if (Number.isNaN(start.getTime()) || start.getTime() < Date.now() - DAY) throw new AppError('VALIDATION_FAILED', 'The travel date must be in the future');
    if (i.travelTo && new Date(`${i.travelTo}T00:00:00Z`) < start) throw new AppError('VALIDATION_FAILED', 'The return date is before the travel date');
  }

  private async checkCustomer(t: TenantContext, customerId?: string): Promise<{ customerId: string | null; branchId: string | null }> {
    if (!customerId) return { customerId: null, branchId: null };
    const c = await this.prisma.tenantCustomer.findFirst({ where: { id: customerId, ...(scopeWhere(t, 'ownerId') as Prisma.TenantCustomerWhereInput) }, select: { id: true, branchId: true } });
    if (!c) throw new AppError('NOT_FOUND', 'Customer not found');
    return { customerId: c.id, branchId: c.branchId };
  }

  private async checkLead(t: TenantContext, leadId?: string): Promise<string | null> {
    if (!leadId) return null;
    const l = await this.prisma.tenantLead.findFirst({ where: { id: leadId, ...(scopeWhere(t, 'assigneeId') as Prisma.TenantLeadWhereInput) }, select: { id: true } });
    if (!l) throw new AppError('NOT_FOUND', 'Lead not found');
    return l.id;
  }
}
