/**
 * Token + balance payment planning and the reminder calendar. Pure functions:
 * the dates and amounts that come out are exactly what is persisted.
 */
export interface PlanPolicy {
  tokenBps: number;
  /** A token plan is only offered when the trip is at least this far away. */
  tokenMinDaysBeforeTrip: number;
  /** Balance falls due this many days before the trip starts. */
  balanceDueDaysBeforeTrip: number;
}

export interface PaymentPlan {
  kind: 'FULL' | 'TOKEN';
  payNowPaise: number;
  balancePaise: number;
  balanceDueAt?: Date;
}

const DAY = 86_400_000;

export function tokenAllowed(tripStart: Date | null | undefined, now: Date, policy: PlanPolicy): boolean {
  if (!tripStart) return false;
  return (tripStart.getTime() - now.getTime()) / DAY >= policy.tokenMinDaysBeforeTrip;
}

export function planPayment(
  requested: 'FULL' | 'TOKEN',
  totalPaise: number,
  tripStart: Date | null | undefined,
  now: Date,
  policy: PlanPolicy,
): PaymentPlan {
  if (requested === 'FULL' || !tokenAllowed(tripStart, now, policy)) {
    return { kind: 'FULL', payNowPaise: totalPaise, balancePaise: 0 };
  }
  // Round the token up to a whole rupee so the customer never sees paise in a deposit.
  const token = Math.min(totalPaise, Math.ceil((totalPaise * policy.tokenBps) / 10_000 / 100) * 100);
  return {
    kind: 'TOKEN',
    payNowPaise: token,
    balancePaise: totalPaise - token,
    balanceDueAt: new Date(tripStart!.getTime() - policy.balanceDueDaysBeforeTrip * DAY),
  };
}

/** Reminders go out this many days before the balance due date. */
export const REMINDER_DAYS = [14, 7, 3] as const;

/**
 * Which reminder (if any) is due now. Returns the smallest not-yet-sent
 * marker that the due date has reached, so a late-starting job still sends the
 * most relevant one exactly once.
 */
export function dueReminder(balanceDueAt: Date, alreadySent: readonly number[], now: Date): number | undefined {
  const daysLeft = (balanceDueAt.getTime() - now.getTime()) / DAY;
  const reached = REMINDER_DAYS.filter((d) => daysLeft <= d && !alreadySent.includes(d));
  if (reached.length === 0) return undefined;
  // If several were missed (job was down), only send the tightest one.
  return Math.min(...reached);
}

export interface RefundableOrder {
  orderId: string;
  capturedPaise: number;
  refundedPaise: number;
  capturedAt: Date;
}

export interface RefundSlice {
  orderId: string;
  amountPaise: number;
}

/**
 * Splits one refund across the booking's payments, newest first, never
 * refunding more than an order captured. Returns the slices and any amount
 * that could not be placed (the caller escalates that).
 */
export function allocateRefund(orders: RefundableOrder[], amountPaise: number): { slices: RefundSlice[]; unplacedPaise: number } {
  let left = amountPaise;
  const slices: RefundSlice[] = [];
  for (const o of [...orders].sort((a, b) => b.capturedAt.getTime() - a.capturedAt.getTime())) {
    if (left <= 0) break;
    const room = o.capturedPaise - o.refundedPaise;
    if (room <= 0) continue;
    const take = Math.min(room, left);
    slices.push({ orderId: o.orderId, amountPaise: take });
    left -= take;
  }
  return { slices, unplacedPaise: left };
}
