import { Inject, Injectable } from '@nestjs/common';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser, hasAnyRole } from '../../../common/auth/auth.types';
import { PolicyService } from '../../../common/auth/policy.service';
import { FieldCipher } from '../../../common/crypto/field-cipher';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { categoryOf, paymentEnabled } from '../../../config/commerce';
import { BookingFacade } from '../../booking';
import { CatalogueFacade, type CatalogueProductType } from '../../catalogue';
import { IdentityDirectory } from '../../identity';
import { PaymentLinkService } from '../../payments';
import { TaxRatesService, tcsFor } from '../../pricing';

export interface ConfirmBookingInput {
  productType: 'PACKAGE' | 'EXPERIENCE' | 'CRUISE' | 'CUSTOM_PACKAGE';
  /** Membership: the plan (its price is used), and for a corporate plan the company and families covered. */
  /** Catalogue product; absent for a tailor-made package (then `title` and `international` are given). */
  productId?: string;
  title?: string;
  international?: boolean;
  travelFrom: string;
  travelTo?: string;
  adults: number;
  children?: number;
  /** The final trip price agreed on the call, GST included, in paise (whole rupees). TCS is added on top when it applies. */
  pricePaise: number;
  /** Advance as a whole percent of the total; defaults to the configured advance. */
  advancePercent?: number;
  /** Lead traveller's PAN: required for international packages (TCS). */
  pan?: string;
  /** Send the advance link right away (when the price needs no approval). */
  sendAdvanceLink?: boolean;
}

const OPEN = ['NEW', 'CONTACTED', 'QUOTED'];
const DAY = 86_400_000;
const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const CATALOGUE: Record<string, CatalogueProductType> = { PACKAGE: 'PACKAGE', EXPERIENCE: 'EXPERIENCE', CRUISE: 'CRUISE' };

/**
 * "Confirm booking" from a trip request: the consultant agreed the trip and the price on the call. Creates the customer
 * account (by phone) if needed, the booking with the consultant's price (GST included) plus TCS for international
 * packages, and the advance; optionally sends the advance payment link at once. A price more than MAX_DISCOUNT_PERCENT
 * below the catalogue price waits for a manager before any link can be sent.
 */
@Injectable()
export class CrmBookingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingFacade,
    private readonly links: PaymentLinkService,
    private readonly catalogue: CatalogueFacade,
    private readonly taxRates: TaxRatesService,
    private readonly directory: IdentityDirectory,
    private readonly cipher: FieldCipher,
    private readonly policy: PolicyService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async confirm(actor: AuthUser, leadId: string, input: ConfirmBookingInput) {
    const lead = await this.prisma.lead.findUnique({ where: { id: leadId } });
    if (!lead) throw new AppError('NOT_FOUND', 'Request not found');
    this.policy.assert(actor, 'lead:update', { assigneeId: lead.assigneeId });
    if (!hasAnyRole(actor, ['ADMIN', 'OPS_MANAGER']) && lead.assigneeId !== actor.sub) throw new AppError('FORBIDDEN', 'Only the consultant who owns this request or a manager can confirm a booking');
    if (!OPEN.includes(lead.status)) throw new AppError('CONFLICT', 'This request is already closed');
    if (lead.bookingId) {
      const existing = await this.bookings.linkBooking({ id: lead.bookingId });
      if (existing && !['CANCELLED', 'EXPIRED', 'REFUNDED'].includes(existing.status)) throw new AppError('CONFLICT', `Booking ${existing.ref} already exists for this request`);
    }


    const category = categoryOf(input.productType);
    if (!category || !paymentEnabled(this.cfg).has(category)) throw new AppError('CONFLICT', `Online payment is not enabled for ${category ?? input.productType}`);
    const adults = input.adults;
    const children = input.children ?? 0;
    if (adults < 1 || adults + children > 50) throw new AppError('VALIDATION_FAILED', 'Between 1 and 50 travellers');
    if (input.pricePaise < 100 || input.pricePaise % 100 !== 0) throw new AppError('VALIDATION_FAILED', 'Enter the price in whole rupees');

    // What it is, and what the catalogue would charge for the same travellers (to check the discount).
    let title = input.title?.trim();
    let international = !!input.international;
    let listPricePaise: number | undefined;
    let productId = input.productId;
    if (input.productType !== 'CUSTOM_PACKAGE') {
      if (!productId) throw new AppError('VALIDATION_FAILED', 'Choose the package, experience or cruise');
      const p = await this.catalogue.requireProduct(CATALOGUE[input.productType]!, productId);
      title = title || p.title;
      international = p.isInternational;
      listPricePaise = Math.round(p.basePricePaise * (adults + (children * this.cfg.CHILD_PRICE_BPS) / 10_000));
    } else {
      if (!title) throw new AppError('VALIDATION_FAILED', 'Give the tailor-made trip a title');
      productId = `custom:${leadId}`;
    }

    const start = new Date(`${input.travelFrom}T00:00:00Z`);
    if (Number.isNaN(start.getTime()) || start.getTime() < Date.now() - DAY) throw new AppError('VALIDATION_FAILED', 'The travel date must be in the future');
    const end = input.travelTo ? new Date(`${input.travelTo}T00:00:00Z`) : undefined;
    if (end && end < start) throw new AppError('VALIDATION_FAILED', 'The return date is before the travel date');

    // International packages: PAN is required and TCS is added as its own line.
    let panEnc: string | undefined;
    let tcsPaise = 0;
    if (international) {
      const pan = input.pan?.trim().toUpperCase();
      if (!pan || !PAN.test(pan)) throw new AppError('VALIDATION_FAILED', 'Enter the lead traveller\'s PAN (e.g. ABCDE1234F): it is required for TCS on international packages');
      panEnc = await this.cipher.encrypt(pan);
      const r = await this.taxRates.tcsRates();
      // Earlier spend this financial year is not tracked yet, so the threshold applies to this booking alone.
      tcsPaise = Math.ceil(tcsFor(input.pricePaise, r.lowBps, { thresholdPaise: r.thresholdPaise, highBps: r.highBps, consumedPaise: 0 }, 0) / 100) * 100;
    }
    const totalPaise = input.pricePaise + tcsPaise;

    // Advance: configured default, adjustable within limits; trips inside the balance window pay in full.
    const pct = input.advancePercent ?? this.cfg.TOKEN_PAYMENT_BPS / 100;
    if (pct < this.cfg.ADVANCE_MIN_PERCENT || pct > this.cfg.ADVANCE_MAX_PERCENT) throw new AppError('VALIDATION_FAILED', `The advance must be between ${this.cfg.ADVANCE_MIN_PERCENT}% and ${this.cfg.ADVANCE_MAX_PERCENT}%`);
    const insideBalanceWindow = start.getTime() - this.cfg.BALANCE_DUE_DAYS_BEFORE_TRIP * DAY <= Date.now();
    const advancePaise = insideBalanceWindow ? totalPaise : Math.min(totalPaise, Math.ceil((totalPaise * pct) / 100 / 100) * 100);

    // Discount check: deeper than allowed needs a manager (a manager confirming it counts as that approval).
    const tooLow = listPricePaise !== undefined && input.pricePaise < listPricePaise * (1 - this.cfg.MAX_DISCOUNT_PERCENT / 100);
    const priceApproval: 'APPROVED' | 'PENDING' = tooLow && !hasAnyRole(actor, ['ADMIN', 'OPS_MANAGER']) ? 'PENDING' : 'APPROVED';

    const customer = await this.customerOf(lead);
    if (!customer) throw new AppError('CONFLICT', 'The customer account for this request is not active');

    const { bookingId, ref } = await this.bookings.createConsultantBooking({
      userId: customer.userId,
      contact: { phone: lead.phone, email: lead.email ?? customer.email },
      category,
      item: { productType: input.productType, productId: productId!, title: title!, adults, children, meta: { leadReference: lead.reference, travelFrom: input.travelFrom, travelTo: input.travelTo ?? null } },
      pricePaise: input.pricePaise,
      gstRateBps: await this.taxRates.gstRateBps(input.productType),
      tcsPaise,
      advancePaise,
      listPricePaise,
      priceApproval,
      tripStartDate: start,
      tripEndDate: end,
      panEnc,
      leadId,
      actorId: actor.sub,
    });

    const rupees = (p: number) => `INR ${Math.round(p / 100).toLocaleString('en-IN')}`;
    await this.prisma.inTransaction(async (tx) => {
      await tx.lead.update({ where: { id: leadId }, data: { status: 'QUOTED', bookingId, userId: customer.userId, firstResponseAt: lead.firstResponseAt ?? new Date(), followUpAt: null, followUpKind: null } });
      // They agreed the trip on a call: that is the response, so the clock stops.
      await tx.slaTimer.updateMany({ where: { leadId, satisfiedAt: null }, data: { satisfiedAt: new Date() } });
      await tx.leadActivity.create({
        data: {
          id: uuid7(),
          leadId,
          type: 'BOOKING',
          note: `Booking ${ref} confirmed: ${title}, ${rupees(totalPaise)}${tcsPaise ? ` incl. TCS ${rupees(tcsPaise)}` : ''}, advance ${rupees(advancePaise)}${priceApproval === 'PENDING' ? ' (price waits for manager approval)' : ''}`,
          actorId: actor.sub,
          data: { bookingId, ref, totalPaise, tcsPaise, advancePaise, listPricePaise: listPricePaise ?? null, priceApproval },
        },
      });
    });
    await this.audit.record({ actorId: actor.sub, action: 'crm.booking.confirm', entityType: 'lead', entityId: leadId, after: { bookingId, ref, pricePaise: input.pricePaise, listPricePaise, tcsPaise, advancePaise, priceApproval } });

    const link = input.sendAdvanceLink && priceApproval === 'APPROVED' ? await this.links.send(actor, ref, insideBalanceWindow ? 'FULL' : 'ADVANCE') : undefined;
    return { bookingId, ref, totalPaise, tcsPaise, advancePaise, listPricePaise: listPricePaise ?? null, priceApproval, fullPayment: insideBalanceWindow, link };
  }

  /** Who the booking belongs to: the account of the mobile number on the request, made if there is none yet. */
  private async customerOf(lead: { phone: string; name: string | null; email: string | null; userId: string | null }) {
    const linked = lead.userId ? await this.directory.getContact(lead.userId) : undefined;
    if (linked && (!linked.phone || linked.phone === lead.phone)) return linked;
    return this.directory.ensureCustomer(lead.phone, { name: lead.name, email: lead.email });
  }

  async approvePrice(actor: AuthUser, ref: string) {
    if (!hasAnyRole(actor, ['ADMIN', 'OPS_MANAGER'])) throw new AppError('FORBIDDEN', 'Only a manager can approve a price');
    const b = await this.bookings.linkBooking({ ref: ref.trim().toUpperCase() });
    if (!b) throw new AppError('NOT_FOUND', 'Booking not found');
    await this.bookings.approvePrice(b.id, actor.sub);
    await this.audit.record({ actorId: actor.sub, action: 'crm.booking.price_approved', entityType: 'booking', entityId: b.id, after: { totalPaise: b.totalPaise, listPricePaise: b.listPricePaise } });
    return { ref: b.ref, priceApproval: 'APPROVED' };
  }
}
