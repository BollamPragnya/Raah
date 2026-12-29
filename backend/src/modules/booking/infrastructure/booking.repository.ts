import { Injectable } from '@nestjs/common';
import { Booking, BookingItem, BookingTraveller, Prisma } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { assertTransition, BookingState, InvalidTransitionError, TransitionTrigger } from '../domain/booking-state-machine';

export type BookingWithRelations = Booking & { items: BookingItem[]; travellers: BookingTraveller[] };

export interface TransitionOptions {
  actorId?: string;
  data?: Record<string, unknown>;
  /** Extra column updates applied atomically with the state change. */
  patch?: Prisma.BookingUpdateInput;
}

@Injectable()
export class BookingRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** `SELECT ... FOR UPDATE` on the booking row: serialises confirm/cancel/expire races. */
  async lock(tx: Tx, bookingId: string): Promise<Booking> {
    await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${bookingId}::uuid FOR UPDATE`;
    const b = await tx.booking.findUnique({ where: { id: bookingId } });
    if (!b) throw new AppError('BKG_NOT_FOUND');
    return b;
  }

  async findByRef(ref: string, client: PrismaService | Tx = this.prisma): Promise<BookingWithRelations | null> {
    return client.booking.findUnique({ where: { ref }, include: { items: { orderBy: { id: 'asc' } }, travellers: { orderBy: { id: 'asc' } } } });
  }

  async findById(id: string, client: PrismaService | Tx = this.prisma): Promise<BookingWithRelations | null> {
    return client.booking.findUnique({ where: { id }, include: { items: { orderBy: { id: 'asc' } }, travellers: { orderBy: { id: 'asc' } } } });
  }

  async mustFindById(id: string, client: PrismaService | Tx = this.prisma): Promise<BookingWithRelations> {
    const b = await this.findById(id, client);
    if (!b) throw new AppError('BKG_NOT_FOUND');
    return b;
  }

  /** Append-only audit trail of everything that happens to a booking. */
  async appendEvent(
    tx: Tx,
    bookingId: string,
    type: string,
    opts: { fromStatus?: string; toStatus?: string; data?: Record<string, unknown>; actorId?: string } = {},
  ): Promise<void> {
    await tx.bookingEvent.create({
      data: {
        id: uuid7(),
        bookingId,
        type,
        fromStatus: opts.fromStatus,
        toStatus: opts.toStatus,
        data: (opts.data ?? undefined) as Prisma.InputJsonValue | undefined,
        actorId: opts.actorId,
      },
    });
  }

  /**
   * The ONLY place a booking's status changes. Validates against the state
   * machine, bumps the version, and records the event in the same transaction.
   * Caller must hold the row lock (call `lock` first).
   */
  async transition(
    tx: Tx,
    current: Pick<Booking, 'id' | 'status'>,
    to: BookingState,
    trigger: TransitionTrigger,
    opts: TransitionOptions = {},
  ): Promise<Booking> {
    try {
      assertTransition(current.status as BookingState, to, trigger);
    } catch (err) {
      if (err instanceof InvalidTransitionError) throw new AppError('BKG_INVALID_TRANSITION', err.message);
      throw err;
    }
    const updated = await tx.booking.update({
      where: { id: current.id },
      data: { ...opts.patch, status: to, version: { increment: 1 } },
    });
    await this.appendEvent(tx, current.id, trigger.toLowerCase(), {
      fromStatus: current.status,
      toStatus: to,
      data: opts.data,
      actorId: opts.actorId,
    });
    return updated;
  }

  async hasEvent(tx: Tx | PrismaService, bookingId: string, type: string, key: string, value: string): Promise<boolean> {
    const rows = await tx.bookingEvent.findMany({ where: { bookingId, type }, select: { data: true } });
    return rows.some((r) => (r.data as Record<string, unknown> | null)?.[key] === value);
  }
}
