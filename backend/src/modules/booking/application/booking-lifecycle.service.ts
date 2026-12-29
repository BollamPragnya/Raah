import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ScheduledJobs } from '../../../common/queue/scheduled-jobs';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { InventoryService } from '../../inventory';
import { BookingRepository } from '../infrastructure/booking.repository';
import { CartService } from './cart.service';
import { holdIdsOf } from './confirm-booking.use-case';

/** Time-driven transitions: unpaid holds lapse, finished trips complete, idle carts are flagged. */
@Injectable()
export class BookingLifecycleService implements OnModuleInit {
  private readonly logger = new Logger(BookingLifecycleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: BookingRepository,
    private readonly inventory: InventoryService,
    private readonly outbox: OutboxService,
    private readonly carts: CartService,
    private readonly scheduled: ScheduledJobs,
  ) {}

  onModuleInit(): void {
    this.scheduled.register('booking.expire-unpaid', '* * * * *', () => this.expireUnpaid());
    this.scheduled.register('booking.complete-trips', '15 3 * * *', () => this.completeFinishedTrips());
    this.scheduled.register('booking.abandoned-carts', '*/10 * * * *', () => this.carts.markAbandoned());
  }

  /** Held / payment-pending bookings whose 15-minute window has closed. */
  async expireUnpaid(now = new Date(), limit = 100): Promise<number> {
    const due = await this.prisma.booking.findMany({
      where: { status: { in: ['HELD', 'PAYMENT_PENDING'] }, holdExpiresAt: { lte: now } },
      orderBy: { holdExpiresAt: 'asc' },
      take: limit,
      select: { id: true },
    });
    let expired = 0;
    for (const { id } of due) {
      try {
        if (await this.expireOne(id)) expired++;
      } catch (err) {
        this.logger.error(`failed to expire booking ${id}: ${(err as Error).message}`);
      }
    }
    return expired;
  }

  async expireOne(bookingId: string, trigger: 'HOLD_LAPSED' | 'PAYMENT_FAILED' | 'ABANDONED' = 'HOLD_LAPSED'): Promise<boolean> {
    const result = await this.prisma.inTransaction(async (tx) => {
      const booking = await this.repo.lock(tx, bookingId);
      if (!['HELD', 'PAYMENT_PENDING'].includes(booking.status)) return false;
      const items = await tx.bookingItem.findMany({ where: { bookingId } });
      for (const item of items) for (const holdId of holdIdsOf(item.meta)) await this.inventory.release(holdId, tx);
      await tx.bookingItem.updateMany({ where: { bookingId }, data: { status: 'CANCELLED' } });
      await this.repo.transition(tx, booking, 'EXPIRED', trigger, { data: { holdExpiresAt: booking.holdExpiresAt?.toISOString() } });
      await this.outbox.publish(tx, { name: 'booking.expired', payload: { bookingId, ref: booking.ref }, aggregateType: 'booking', aggregateId: bookingId });
      return true;
    });
    return result;
  }

  /** "Trip ends": fulfilled bookings whose last day has passed become COMPLETED (unlocks reviews and referral rewards). */
  async completeFinishedTrips(now = new Date(), limit = 500): Promise<number> {
    const today = new Date(now.toISOString().slice(0, 10));
    const due = await this.prisma.booking.findMany({
      // A booking without an end date (some consultant bookings) ends with its start date.
      where: { status: 'FULFILLED', OR: [{ tripEndDate: { lt: today } }, { tripEndDate: null, tripStartDate: { lt: today } }] },
      take: limit,
      select: { id: true },
    });
    let done = 0;
    for (const { id } of due) {
      await this.prisma.inTransaction(async (tx) => {
        const booking = await this.repo.lock(tx, id);
        if (booking.status !== 'FULFILLED') return;
        await this.repo.transition(tx, booking, 'COMPLETED', 'TRIP_ENDED', { patch: { completedAt: now } });
        await tx.bookingItem.updateMany({ where: { bookingId: id, status: 'FULFILLED' }, data: { status: 'COMPLETED' } });
        await this.outbox.publish(tx, {
          name: 'booking.completed',
          payload: { bookingId: id, ref: booking.ref, userId: booking.userId },
          aggregateType: 'booking',
          aggregateId: id,
        });
        done++;
      });
    }
    return done;
  }
}
