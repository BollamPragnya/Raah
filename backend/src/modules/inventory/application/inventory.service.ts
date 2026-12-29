import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { RedisService } from '../../../common/redis/redis.service';
import {
  applyCommit,
  applyHold,
  applyRelease,
  applyResize,
  applyReturn,
  available,
  Capacity,
  CapacityError,
  stockSignal,
} from '../domain/capacity';

export const HOLD_TTL_SECONDS = 15 * 60;

export interface HoldView {
  id: string;
  departureId: string;
  qty: number;
  status: 'ACTIVE' | 'COMMITTED' | 'RELEASED' | 'EXPIRED';
  expiresAt: Date;
}

export interface DepartureView {
  id: string;
  itemType: string;
  itemId: string;
  batchId: string | null;
  date: Date;
  endDate: Date | null;
  status: 'OPEN' | 'CLOSED' | 'CANCELLED';
  available: number;
  total: number;
}

export interface HoldRequest {
  departureId: string;
  qty: number;
  /** Cart/user reference, kept for diagnostics only. */
  ownerRef?: string;
  ttlSeconds?: number;
}

interface CapacityRow {
  total: number;
  held: number;
  sold: number;
  lowThreshold: number;
}

/**
 * Seat inventory. Every mutation takes a row lock on the departure's capacity
 * (`SELECT ... FOR UPDATE`) so concurrent buyers serialise and can never
 * oversell; holds also get a Redis TTL key and a DB expiry job releases them.
 * Mutations accept an optional outer transaction so the booking module can
 * commit seats in the SAME transaction as the booking itself.
 */
@Injectable()
export class InventoryService {
  private readonly logger = new Logger(InventoryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly redis: RedisService,
  ) {}

  // -- holds ----------------------------------------------------------------

  async hold(req: HoldRequest, outerTx?: Tx): Promise<HoldView> {
    const ttl = req.ttlSeconds ?? HOLD_TTL_SECONDS;
    const hold = await this.run(outerTx, async (tx) => {
      const dep = await tx.departure.findUnique({ where: { id: req.departureId } });
      if (!dep) throw new AppError('NOT_FOUND', 'Departure not found');
      if (dep.status !== 'OPEN' || dep.date < startOfToday()) throw new AppError('INV_SOLD_OUT', 'Departure is closed for booking');

      const before = await this.lock(tx, req.departureId);
      let after: Capacity;
      try {
        after = applyHold(before, req.qty);
      } catch (err) {
        throw this.mapCapacityError(err);
      }
      await this.save(tx, req.departureId, after);

      const created = await tx.hold.create({
        data: {
          id: uuid7(),
          departureId: req.departureId,
          qty: req.qty,
          ownerRef: req.ownerRef,
          expiresAt: new Date(Date.now() + ttl * 1000),
        },
      });
      await this.signal(tx, req.departureId, before, after);
      return created;
    });
    await this.mirrorHold(hold.id, ttl);
    return toHoldView(hold);
  }

  /** Re-labels an existing ACTIVE hold (e.g. a waitlist offer) and extends its TTL for checkout. */
  async adoptHold(holdId: string, ownerRef: string, ttlSeconds = HOLD_TTL_SECONDS, outerTx?: Tx): Promise<HoldView> {
    const hold = await this.run(outerTx, async (tx) => {
      const h = await tx.hold.findUnique({ where: { id: holdId } });
      if (!h || h.status !== 'ACTIVE') throw new AppError('INV_HOLD_EXPIRED');
      return tx.hold.update({ where: { id: holdId }, data: { ownerRef, expiresAt: new Date(Date.now() + ttlSeconds * 1000) } });
    });
    await this.mirrorHold(holdId, ttlSeconds);
    return toHoldView(hold);
  }

  /** Pushes an ACTIVE hold's expiry out (staff extending a waitlist offer). Returns the new expiry; INV_HOLD_EXPIRED if it already lapsed. */
  async extendHold(holdId: string, expiresAt: Date, outerTx?: Tx): Promise<HoldView> {
    const hold = await this.run(outerTx, async (tx) => {
      const { count } = await tx.hold.updateMany({ where: { id: holdId, status: 'ACTIVE' }, data: { expiresAt } });
      if (count !== 1) throw new AppError('INV_HOLD_EXPIRED');
      return tx.hold.findUniqueOrThrow({ where: { id: holdId } });
    });
    await this.mirrorHold(holdId, Math.max(1, Math.ceil((expiresAt.getTime() - Date.now()) / 1000)));
    return toHoldView(hold);
  }

  /** Returns true if seats were released, false if the hold was already settled (idempotent). */
  async release(holdId: string, outerTx?: Tx): Promise<boolean> {
    return this.settleActive(holdId, 'RELEASED', outerTx);
  }

  /** Called by the expiry job; same as release but records EXPIRED. */
  async expire(holdId: string): Promise<boolean> {
    return this.settleActive(holdId, 'EXPIRED');
  }

  /**
   * Payment captured: held seats become sold, idempotently. If the hold already
   * lapsed (late payment), try to re-acquire the seats; otherwise the caller's
   * saga must refund (throws INV_HOLD_EXPIRED / INV_SOLD_OUT).
   */
  async commit(holdId: string, bookingId: string, outerTx?: Tx): Promise<HoldView> {
    const hold = await this.run(outerTx, async (tx) => {
      const pre = await tx.hold.findUnique({ where: { id: holdId } });
      if (!pre) throw new AppError('INV_HOLD_NOT_FOUND');
      const before = await this.lock(tx, pre.departureId);
      const h = await tx.hold.findUniqueOrThrow({ where: { id: holdId } }); // re-read under the lock

      if (h.status === 'COMMITTED') {
        if (h.bookingId === bookingId) return h;
        throw new AppError('CONFLICT', 'Hold already committed to another booking');
      }
      if (h.status === 'RELEASED') throw new AppError('INV_HOLD_EXPIRED');

      let working = before;
      if (h.status === 'EXPIRED') {
        try {
          working = applyHold(before, h.qty); // seats were returned on expiry: take them again if still free
        } catch (err) {
          throw this.mapCapacityError(err);
        }
      }
      let after: Capacity;
      try {
        after = applyCommit(working, h.qty);
      } catch (err) {
        throw this.mapCapacityError(err);
      }
      await this.save(tx, h.departureId, after);
      const done = await tx.hold.update({ where: { id: holdId }, data: { status: 'COMMITTED', bookingId, settledAt: new Date() } });
      await this.signal(tx, h.departureId, before, after);
      return done;
    });
    return toHoldView(hold);
  }

  /** Cancelled booking (whole or part): committed seats go back on sale. */
  async returnSeats(holdId: string, qty?: number, outerTx?: Tx): Promise<void> {
    const departureId = await this.run(outerTx, async (tx) => {
      const pre = await tx.hold.findUnique({ where: { id: holdId } });
      if (!pre) throw new AppError('INV_HOLD_NOT_FOUND');
      const before = await this.lock(tx, pre.departureId);
      const h = await tx.hold.findUniqueOrThrow({ where: { id: holdId } });
      if (h.status !== 'COMMITTED') return undefined; // nothing to return (idempotent)
      const n = qty ?? h.qty;
      let after: Capacity;
      try {
        after = applyReturn(before, n);
      } catch (err) {
        throw this.mapCapacityError(err);
      }
      await this.save(tx, h.departureId, after);
      await tx.hold.update({
        where: { id: holdId },
        data: n >= h.qty ? { status: 'RELEASED', qty: 0, settledAt: new Date() } : { qty: h.qty - n },
      });
      await this.outbox.publish(tx, {
        name: 'inventory.released',
        payload: { departureId: h.departureId, qty: n },
        aggregateType: 'departure',
        aggregateId: h.departureId,
      });
      return h.departureId;
    });
    if (departureId) this.logger.debug(`returned seats on ${departureId}`);
  }

  /** Releases every ACTIVE hold past its expiry. Run each minute by the worker. */
  async expireDueHolds(now = new Date(), limit = 200): Promise<number> {
    const due = await this.prisma.hold.findMany({
      where: { status: 'ACTIVE', expiresAt: { lte: now } },
      orderBy: { expiresAt: 'asc' },
      take: limit,
      select: { id: true },
    });
    let released = 0;
    for (const { id } of due) {
      try {
        if (await this.expire(id)) released++;
      } catch (err) {
        this.logger.error(`failed to expire hold ${id}: ${(err as Error).message}`);
      }
    }
    return released;
  }

  async getHold(holdId: string): Promise<HoldView | undefined> {
    const h = await this.prisma.hold.findUnique({ where: { id: holdId } });
    return h ? toHoldView(h) : undefined;
  }

  // -- reads ----------------------------------------------------------------

  async getDeparture(id: string): Promise<DepartureView | undefined> {
    const d = await this.prisma.departure.findUnique({ where: { id }, include: { capacity: true } });
    return d ? toDepartureView(d) : undefined;
  }

  async findDeparture(itemType: string, itemId: string, date: Date): Promise<DepartureView | undefined> {
    const d = await this.prisma.departure.findUnique({
      where: { itemType_itemId_date: { itemType, itemId, date } },
      include: { capacity: true },
    });
    return d ? toDepartureView(d) : undefined;
  }

  async listDepartures(itemType: string, itemId: string, from: Date, to: Date): Promise<DepartureView[]> {
    const rows = await this.prisma.departure.findMany({
      where: { itemType, itemId, date: { gte: from, lte: to } },
      include: { capacity: true },
      orderBy: { date: 'asc' },
      take: 400,
    });
    return rows.map(toDepartureView);
  }

  async listRates(itemType: string, itemId: string, from: Date, to: Date): Promise<Array<{ date: Date; costPaise: number }>> {
    const rows = await this.prisma.rateCalendar.findMany({ where: { itemType, itemId, date: { gte: from, lte: to } }, orderBy: { date: 'asc' }, take: 400 });
    return rows.map((r) => ({ date: r.date, costPaise: r.costPaise }));
  }

  /** Open departures between two dates with their seats (the home page's "departing soon" and group tours). */
  async upcomingDepartures(from: Date, to: Date, take = 500): Promise<Array<{ itemType: string; itemId: string; date: string; total: number; seatsLeft: number; booked: number }>> {
    const rows = await this.prisma.departure.findMany({
      where: { status: 'OPEN', date: { gte: from, lte: to }, capacity: { isNot: null } },
      include: { capacity: true },
      orderBy: { date: 'asc' },
      take,
    });
    return rows.map((r) => ({ itemType: r.itemType, itemId: r.itemId, date: r.date.toISOString().slice(0, 10), total: r.capacity!.total, seatsLeft: available(r.capacity!), booked: r.capacity!.sold }));
  }

  /** Search-facing stock summary: next bookable date, whether everything is sold out, whether stock is low. */
  async availabilitySummary(itemType: string, itemId: string): Promise<{ hasDepartures: boolean; nextDate?: string; soldOut: boolean; lowStock: boolean }> {
    const rows = await this.prisma.departure.findMany({
      where: { itemType, itemId, status: 'OPEN', date: { gte: startOfToday() } },
      include: { capacity: true },
      orderBy: { date: 'asc' },
      take: 200,
    });
    if (rows.length === 0) return { hasDepartures: false, soldOut: false, lowStock: false };
    const open = rows.filter((r) => r.capacity && available(r.capacity) > 0);
    return {
      hasDepartures: true,
      nextDate: open[0]?.date.toISOString().slice(0, 10),
      soldOut: open.length === 0,
      lowStock: open.some((r) => r.capacity && available(r.capacity) <= r.capacity.lowThreshold),
    };
  }

  async getRate(itemType: string, itemId: string, date: Date): Promise<{ costPaise: number; currency: string } | undefined> {
    const r = await this.prisma.rateCalendar.findUnique({ where: { itemType_itemId_date: { itemType, itemId, date } } });
    return r ? { costPaise: r.costPaise, currency: r.currency } : undefined;
  }

  /** Sum of daily rates for [from, to) - e.g. nights of a hotel stay. Undefined if any night has no rate. */
  async getStayCost(itemType: string, itemId: string, from: Date, to: Date): Promise<{ costPaise: number; currency: string; nights: number } | undefined> {
    const rows = await this.prisma.rateCalendar.findMany({
      where: { itemType, itemId, date: { gte: from, lt: to } },
      orderBy: { date: 'asc' },
    });
    const nights = Math.round((to.getTime() - from.getTime()) / 86_400_000);
    if (nights <= 0 || rows.length !== nights) return undefined;
    return { costPaise: rows.reduce((s, r) => s + r.costPaise, 0), currency: rows[0]!.currency, nights };
  }

  // -- admin ----------------------------------------------------------------

  async createDeparture(input: {
    itemType: string;
    itemId: string;
    batchId?: string;
    date: Date;
    endDate?: Date;
    total: number;
    lowThreshold?: number;
  }): Promise<DepartureView> {
    const id = uuid7();
    try {
      await this.prisma.departure.create({
        data: {
          id,
          itemType: input.itemType,
          itemId: input.itemId,
          batchId: input.batchId,
          date: input.date,
          endDate: input.endDate,
          capacity: { create: { total: input.total, lowThreshold: input.lowThreshold ?? 3 } },
        },
      });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') throw new AppError('CONFLICT', 'A departure already exists for that item and date');
      throw err;
    }
    return (await this.getDeparture(id))!;
  }

  async resize(departureId: string, total: number): Promise<DepartureView> {
    await this.prisma.inTransaction(async (tx) => {
      const before = await this.lock(tx, departureId);
      let after: Capacity;
      try {
        after = applyResize(before, total);
      } catch (err) {
        throw this.mapCapacityError(err);
      }
      await this.save(tx, departureId, after);
      if (available(after) > available(before)) {
        await this.outbox.publish(tx, {
          name: 'inventory.released',
          payload: { departureId, qty: available(after) - available(before) },
          aggregateType: 'departure',
          aggregateId: departureId,
        });
      }
    });
    return (await this.getDeparture(departureId))!;
  }

  async setStatus(departureId: string, status: 'OPEN' | 'CLOSED' | 'CANCELLED'): Promise<void> {
    await this.prisma.departure.update({ where: { id: departureId }, data: { status } });
  }

  async setRates(rows: Array<{ itemType: string; itemId: string; date: Date; costPaise: number; currency?: string; minStay?: number }>): Promise<number> {
    await this.prisma.inTransaction(async (tx) => {
      for (const r of rows) {
        await tx.rateCalendar.upsert({
          where: { itemType_itemId_date: { itemType: r.itemType, itemId: r.itemId, date: r.date } },
          create: { id: uuid7(), ...r, currency: r.currency ?? 'INR' },
          update: { costPaise: r.costPaise, currency: r.currency ?? 'INR', minStay: r.minStay },
        });
      }
      for (const itemType of new Set(rows.map((r) => r.itemType))) {
        const itemIds = [...new Set(rows.filter((r) => r.itemType === itemType).map((r) => r.itemId))];
        await this.outbox.publish(tx, { name: 'inventory.rates_changed', payload: { itemType, itemIds }, aggregateType: itemType.toLowerCase(), aggregateId: itemIds[0]! });
      }
    });
    return rows.length;
  }

  // -- consistency ----------------------------------------------------------

  /**
   * Nightly: compare each capacity row with the holds that should justify it.
   * `held` is derivable from ACTIVE holds so it is auto-healed; a `sold`
   * mismatch means money/seat drift and is reported loudly for humans.
   */
  async checkConsistency(): Promise<{ healed: number; soldMismatches: number }> {
    const rows = await this.prisma.$queryRaw<
      Array<{ departureId: string; held: number; sold: number; heldActual: number; soldActual: number }>
    >(Prisma.sql`
      SELECT c."departureId", c.held, c.sold,
             COALESCE(SUM(h.qty) FILTER (WHERE h.status = 'ACTIVE'), 0)::int AS "heldActual",
             COALESCE(SUM(h.qty) FILTER (WHERE h.status = 'COMMITTED'), 0)::int AS "soldActual"
      FROM batch_capacity c
      LEFT JOIN holds h ON h."departureId" = c."departureId"
      GROUP BY c."departureId", c.held, c.sold
      HAVING c.held <> COALESCE(SUM(h.qty) FILTER (WHERE h.status = 'ACTIVE'), 0)
          OR c.sold <> COALESCE(SUM(h.qty) FILTER (WHERE h.status = 'COMMITTED'), 0)`);

    let healed = 0;
    let soldMismatches = 0;
    for (const r of rows) {
      if (r.sold !== r.soldActual) {
        soldMismatches++;
        this.logger.error(`INVENTORY DRIFT departure=${r.departureId}: sold=${r.sold} but committed holds=${r.soldActual}`);
      }
      if (r.held !== r.heldActual) {
        await this.prisma.inTransaction(async (tx) => {
          const cap = await this.lock(tx, r.departureId);
          const actual = await tx.hold.aggregate({ where: { departureId: r.departureId, status: 'ACTIVE' }, _sum: { qty: true } });
          await this.save(tx, r.departureId, { ...cap, held: actual._sum.qty ?? 0 });
        });
        healed++;
        this.logger.warn(`healed held for departure=${r.departureId}: ${r.held} -> ${r.heldActual}`);
      }
    }
    return { healed, soldMismatches };
  }

  // -- internals ------------------------------------------------------------

  private async settleActive(holdId: string, to: 'RELEASED' | 'EXPIRED', outerTx?: Tx): Promise<boolean> {
    const result = await this.run(outerTx, async (tx) => {
      const pre = await tx.hold.findUnique({ where: { id: holdId } });
      if (!pre) return undefined;
      const before = await this.lock(tx, pre.departureId);
      const h = await tx.hold.findUniqueOrThrow({ where: { id: holdId } });
      if (h.status !== 'ACTIVE') return undefined;
      const after = applyRelease(before, h.qty);
      await this.save(tx, h.departureId, after);
      await tx.hold.update({ where: { id: holdId }, data: { status: to, settledAt: new Date() } });
      await this.outbox.publish(tx, {
        name: 'inventory.released',
        payload: { departureId: h.departureId, qty: h.qty },
        aggregateType: 'departure',
        aggregateId: h.departureId,
      });
      return h.departureId;
    });
    if (result) await this.redis.client.del(`hold:${holdId}`).catch(() => undefined);
    return result !== undefined;
  }

  private run<T>(outer: Tx | undefined, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return outer ? fn(outer) : this.prisma.inTransaction(fn);
  }

  /** `SELECT ... FOR UPDATE`: the serialisation point for a departure. */
  private async lock(tx: Tx, departureId: string): Promise<Capacity> {
    const rows = await tx.$queryRaw<CapacityRow[]>(Prisma.sql`
      SELECT total, held, sold, "lowThreshold"
      FROM batch_capacity
      WHERE "departureId" = ${departureId}::uuid
      FOR UPDATE`);
    if (rows.length === 0) throw new AppError('NOT_FOUND', 'Capacity not configured for departure');
    return rows[0]!;
  }

  private async save(tx: Tx, departureId: string, c: Capacity): Promise<void> {
    await tx.batchCapacity.update({ where: { departureId }, data: { total: c.total, held: c.held, sold: c.sold } });
  }

  private async signal(tx: Tx, departureId: string, before: Capacity, after: Capacity): Promise<void> {
    const s = stockSignal(before, after);
    if (s === 'LOW') {
      await this.outbox.publish(tx, {
        name: 'inventory.low',
        payload: { departureId, available: available(after) },
        aggregateType: 'departure',
        aggregateId: departureId,
      });
    } else if (s === 'SOLD_OUT') {
      await this.outbox.publish(tx, {
        name: 'inventory.soldout',
        payload: { departureId },
        aggregateType: 'departure',
        aggregateId: departureId,
      });
    }
  }

  private async mirrorHold(holdId: string, ttlSeconds: number): Promise<void> {
    await this.redis.client.set(`hold:${holdId}`, '1', 'EX', ttlSeconds).catch((err: Error) =>
      this.logger.warn(`hold TTL mirror failed: ${err.message}`),
    );
  }

  private mapCapacityError(err: unknown): unknown {
    if (err instanceof CapacityError) {
      if (err.code === 'SOLD_OUT') return new AppError('INV_SOLD_OUT', err.message);
      return new AppError('VALIDATION_FAILED', err.message);
    }
    return err;
  }
}

const startOfToday = (): Date => new Date(new Date().toISOString().slice(0, 10));

function toHoldView(h: { id: string; departureId: string; qty: number; status: string; expiresAt: Date }): HoldView {
  return { id: h.id, departureId: h.departureId, qty: h.qty, status: h.status as HoldView['status'], expiresAt: h.expiresAt };
}

function toDepartureView(d: {
  id: string;
  itemType: string;
  itemId: string;
  batchId: string | null;
  date: Date;
  endDate: Date | null;
  status: string;
  capacity: { total: number; held: number; sold: number; lowThreshold: number } | null;
}): DepartureView {
  const cap = d.capacity ?? { total: 0, held: 0, sold: 0, lowThreshold: 3 };
  return {
    id: d.id,
    itemType: d.itemType,
    itemId: d.itemId,
    batchId: d.batchId,
    date: d.date,
    endDate: d.endDate,
    status: d.status as DepartureView['status'],
    available: Math.max(0, available(cap)),
    total: cap.total,
  };
}
