import { Injectable } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { HoldView, InventoryService } from '../../inventory';
import { ResolvedCost, StoredQuote } from '../../pricing';

export interface Acquired {
  holds: HoldView[];
  /** item index -> hold ids (several for a multi-night stay). */
  byItem: Map<number, string[]>;
}

const NIGHT = 86_400_000;

/** Turns a quote's items into seat holds (shared by new bookings and modifications). */
@Injectable()
export class SeatAcquirer {
  constructor(private readonly inventory: InventoryService) {}

  /**
   * `peopleOverride` (item index -> seats) holds fewer seats than the quote asks for: a modification that
   * keeps the same departure only needs the extra seats, and 0 means "keep what is already held".
   */
  async acquire(userId: string, quote: StoredQuote, existing: Record<string, string> = {}, peopleOverride: Record<number, number> = {}): Promise<Acquired> {
    const out: Acquired = { holds: [], byItem: new Map() };
    try {
      for (const [i, r] of quote.resolved.entries()) {
        const item = quote.items[i]!;
        const people = peopleOverride[i] ?? item.adults + (item.children ?? 0);
        const ids: string[] = [];
        if (people === 0) continue;

        if (r.productType === 'ROOM_TYPE') {
          const nightHolds = await this.holdNights(userId, r, item.checkIn!, item.checkOut!, item.rooms ?? 1);
          out.holds.push(...nightHolds);
          ids.push(...nightHolds.map((h) => h.id));
        } else if (r.departureId) {
          const adopted = existing[r.departureId];
          const hold = adopted
            ? await this.inventory.adoptHold(adopted, `user:${userId}`)
            : await this.inventory.hold({ departureId: r.departureId, qty: people, ownerRef: `user:${userId}` });
          if (adopted && hold.qty !== people) throw new AppError('VALIDATION_FAILED', 'Waitlist hold does not match the party size');
          out.holds.push(hold);
          ids.push(hold.id);
        }
        if (ids.length) out.byItem.set(i, ids);
      }
    } catch (err) {
      await this.release(out);
      throw err;
    }
    return out;
  }

  async release(acquired: Acquired): Promise<void> {
    await Promise.allSettled(acquired.holds.map((h) => this.inventory.release(h.id)));
  }

  /** Room inventory is per night. All nights must be on sale (or none are inventory-controlled). */
  private async holdNights(userId: string, r: ResolvedCost, checkIn: string, checkOut: string, rooms: number): Promise<HoldView[]> {
    const nights = Math.round((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / NIGHT);
    const departures = [];
    for (let n = 0; n < nights; n++) {
      const d = await this.inventory.findDeparture('ROOM_TYPE', r.productId, new Date(new Date(checkIn).getTime() + n * NIGHT));
      if (d) departures.push(d);
    }
    if (departures.length === 0) return []; // room is not inventory-controlled
    if (departures.length !== nights) throw new AppError('INV_SOLD_OUT', 'The room is not on sale for every night requested');
    const held: HoldView[] = [];
    try {
      for (const d of departures) held.push(await this.inventory.hold({ departureId: d.id, qty: rooms, ownerRef: `user:${userId}` }));
    } catch (err) {
      await Promise.all(held.map((h) => this.inventory.release(h.id)));
      throw err;
    }
    return held;
  }
}
