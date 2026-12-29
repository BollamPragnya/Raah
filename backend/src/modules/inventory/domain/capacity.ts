export class CapacityError extends Error {
  constructor(
    readonly code: 'SOLD_OUT' | 'INVALID_QTY' | 'UNDERFLOW' | 'BELOW_COMMITMENTS',
    message: string,
  ) {
    super(message);
  }
}

/** Seat accounting for one departure. Invariant: held + sold <= total. */
export interface Capacity {
  total: number;
  held: number;
  sold: number;
  lowThreshold: number;
}

export const available = (c: Capacity): number => c.total - c.held - c.sold;

const assertQty = (qty: number): void => {
  if (!Number.isInteger(qty) || qty <= 0) throw new CapacityError('INVALID_QTY', `qty must be a positive integer, got ${qty}`);
};

/** Reserve seats for the hold window. */
export function applyHold(c: Capacity, qty: number): Capacity {
  assertQty(qty);
  if (available(c) < qty) throw new CapacityError('SOLD_OUT', `requested ${qty}, available ${available(c)}`);
  return { ...c, held: c.held + qty };
}

/** Hold lapsed or was abandoned: seats go back on sale. */
export function applyRelease(c: Capacity, qty: number): Capacity {
  assertQty(qty);
  if (c.held < qty) throw new CapacityError('UNDERFLOW', `releasing ${qty} but only ${c.held} held`);
  return { ...c, held: c.held - qty };
}

/** Payment captured: held seats become sold. */
export function applyCommit(c: Capacity, qty: number): Capacity {
  assertQty(qty);
  if (c.held < qty) throw new CapacityError('UNDERFLOW', `committing ${qty} but only ${c.held} held`);
  return { ...c, held: c.held - qty, sold: c.sold + qty };
}

/** Booking (part) cancelled after commit: sold seats return to stock. */
export function applyReturn(c: Capacity, qty: number): Capacity {
  assertQty(qty);
  if (c.sold < qty) throw new CapacityError('UNDERFLOW', `returning ${qty} but only ${c.sold} sold`);
  return { ...c, sold: c.sold - qty };
}

/** Admin changes total capacity: never below what is already promised. */
export function applyResize(c: Capacity, total: number): Capacity {
  if (!Number.isInteger(total) || total < 0) throw new CapacityError('INVALID_QTY', 'total must be >= 0');
  if (total < c.held + c.sold) {
    throw new CapacityError('BELOW_COMMITMENTS', `cannot go below ${c.held + c.sold} (held + sold)`);
  }
  return { ...c, total };
}

export type StockSignal = 'LOW' | 'SOLD_OUT' | null;

/** Which alert (if any) a change just triggered. Fires on crossing, not on every call. */
export function stockSignal(before: Capacity, after: Capacity): StockSignal {
  const a0 = available(before);
  const a1 = available(after);
  if (a1 === 0 && a0 > 0) return 'SOLD_OUT';
  if (a1 > 0 && a1 <= after.lowThreshold && a0 > after.lowThreshold) return 'LOW';
  return null;
}
