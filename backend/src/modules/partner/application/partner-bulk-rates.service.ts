import { Injectable } from '@nestjs/common';
import { AuditService } from '../../../common/audit/audit.service';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { expandDates, isoCalendarDay, InventoryService, type DepartureView } from '../../inventory';
import { PartnerContentService } from './partner-content.service';

const RATEABLE = ['PACKAGE', 'EXPERIENCE'] as const;

export interface BulkInput {
  productType: string;
  productId: string;
  from: string;
  to: string;
  /** 0 = Sunday ... 6 = Saturday; empty or missing = every day. */
  weekdays?: number[];
  /** New price per day (per night for a room). Goes to our team for approval. */
  ratePaise?: number;
  /** Rooms (or seats) on sale per day. Applies at once. */
  inventory?: number;
  /** Take the days off sale (true) or put them back (false). Applies at once. */
  closed?: boolean;
  /** Minimum nights for stays arriving on these days (rooms only); null clears it. Applies at once. */
  minNights?: number | null;
  preview?: boolean;
}

export interface DayState {
  ratePaise: number;
  closed: boolean;
  rooms: { total: number; available: number } | null;
  minNights: number | null;
}

/**
 * Partner bulk editing of rates and availability (K18): one request changes a range of dates, optionally only some
 * weekdays. A preview shows every day before and after. Rooms on sale, closed days and minimum nights apply at once (like
 * blocked dates); a price goes to our team as a rate request, like any other partner rate.
 */
@Injectable()
export class PartnerBulkRatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly content: PartnerContentService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
  ) {}

  async bulk(partnerId: string, actorId: string, input: BulkInput) {
    if (!(RATEABLE as readonly string[]).includes(input.productType)) throw new AppError('VALIDATION_FAILED', 'Rates apply to rooms, packages, experiences and cruises');
    if (!(await this.content.owns(partnerId, input.productType, input.productId))) throw new AppError('FORBIDDEN', 'That product is not one of yours');
    if (input.ratePaise === undefined && input.inventory === undefined && input.closed === undefined && input.minNights === undefined) throw new AppError('VALIDATION_FAILED', 'Choose what to change: price, rooms, closed or minimum nights');
    let dates: string[];
    try {
      dates = expandDates(input.from, input.to, input.weekdays ?? []);
    } catch (e) {
      throw new AppError('VALIDATION_FAILED', (e as Error).message);
    }
    if (dates.length === 0) throw new AppError('VALIDATION_FAILED', 'None of the chosen weekdays fall in these dates');
    if (dates[0]! < isoCalendarDay(new Date())) throw new AppError('VALIDATION_FAILED', 'Changes cannot start in the past');

    const base = await this.basePrice(input.productType, input.productId);
    const from = new Date(`${dates[0]}T00:00:00Z`);
    const to = new Date(`${dates[dates.length - 1]}T00:00:00Z`);
    const [rows, departures] = await Promise.all([
      this.prisma.rateCalendar.findMany({ where: { itemType: input.productType, itemId: input.productId, date: { gte: from, lte: to } } }),
      this.inventory.listDepartures(input.productType, input.productId, from, to),
    ]);
    const rowByDate = new Map(rows.map((r) => [isoCalendarDay(r.date), r]));
    const depByDate = new Map(departures.map((d) => [isoCalendarDay(d.date), d]));

    const updatedDays = dates.map((date) => {
      const row = rowByDate.get(date);
      const dep = depByDate.get(date);
      const before: DayState = { ratePaise: row?.costPaise ?? base, closed: (row?.closed ?? false) || dep?.status === 'CLOSED', rooms: dep ? { total: dep.total, available: dep.available } : null, minNights: row?.minStay ?? null };
      const after: DayState = { ...before, rooms: before.rooms ? { ...before.rooms } : null };
      const notes: string[] = [];
      if (input.ratePaise !== undefined) after.ratePaise = input.ratePaise;
      if (input.closed !== undefined) after.closed = input.closed;
      if (input.minNights !== undefined) after.minNights = input.minNights;
      if (input.inventory !== undefined) {
        const booked = dep ? dep.total - dep.available : 0;
        if (!dep) notes.push('No departure on this date: add one first');
        else if (input.inventory < booked) notes.push(`${booked} already booked: rooms stay at ${dep!.total}`);
        else after.rooms = { total: input.inventory, available: input.inventory - booked };
      }
      if (input.closed !== undefined && !dep) notes.push('No departure on this date');
      return { date, before, after, notes };
    });

    if (input.preview) return { preview: true, ratePendingApproval: input.ratePaise !== undefined, updatedDays };

    // Apply what applies at once.
    for (const day of updatedDays) {
      const dep = depByDate.get(day.date);
      let current: DepartureView | undefined = dep;
      if (input.inventory !== undefined && !day.notes.length) {
        if (dep) current = await this.inventory.resize(dep.id, input.inventory);
      }
      if (input.closed !== undefined && current) {
        const wanted = input.closed ? 'CLOSED' : 'OPEN';
        if (current.status !== wanted && current.status !== 'CANCELLED') await this.inventory.setStatus(current.id, wanted);
      }
    }

    // A price is a commercial change: it waits for our team, like any rate a partner proposes.
    let rateRequestId: string | undefined;
    if (input.ratePaise !== undefined) {
      const clash = await this.prisma.partnerRate.findFirst({ where: { partnerId, productType: input.productType, productId: input.productId, status: 'PENDING', fromDate: { lte: to }, toDate: { gte: from } } });
      if (clash) throw new AppError('CONFLICT', 'A price for these dates is already waiting for review. Cancel it first or wait for the decision.');
      rateRequestId = uuid7();
      await this.prisma.partnerRate.create({ data: { id: rateRequestId, partnerId, productType: input.productType, productId: input.productId, fromDate: from, toDate: to, costPaise: input.ratePaise, weekdays: input.weekdays ?? [] } });
    }
    await this.audit.record({ actorId, action: 'partner.rates.bulk', entityType: input.productType.toLowerCase(), entityId: input.productId, after: { from: dates[0], to: dates[dates.length - 1], days: dates.length, weekdays: input.weekdays ?? [], ratePaise: input.ratePaise, inventory: input.inventory, closed: input.closed, minNights: input.minNights } });
    return { preview: false, ratePendingApproval: input.ratePaise !== undefined, rateRequestId, updatedDays };
  }

  private async basePrice(type: string, id: string): Promise<number> {
    const select = { basePricePaise: true } as const;
    const row = type === 'PACKAGE'
      ? await this.prisma.package.findUnique({ where: { id }, select })
      : type === 'EXPERIENCE'
        ? await this.prisma.experience.findUnique({ where: { id }, select })
        : null;
    if (!row) throw new AppError('NOT_FOUND', 'Product not found');
    return row.basePricePaise;
  }
}
