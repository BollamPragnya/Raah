export type OfferType = 'COUPON' | 'BANK_OFFER' | 'FLASH_DEAL';

export interface OfferCandidate {
  id: string;
  type: OfferType;
  label: string;
  kind: 'PERCENT' | 'FLAT';
  valueBps?: number;
  flatPaise?: number;
  maxDiscountPaise?: number;
  /** Stackable offers combine; a non-stackable offer excludes every other offer. */
  stackable: boolean;
  /**
   * Amount this offer applies to. Order-level offers use the whole order;
   * flash deals only apply to the discounted item's own amount.
   */
  scopeAmountPaise?: number;
}

export interface AppliedOffer {
  id: string;
  type: OfferType;
  label: string;
  discountPaise: number;
}

export interface Evaluation {
  applied: AppliedOffer[];
  totalDiscountPaise: number;
}

const MAX_STACK_CANDIDATES = 10; // 2^10 subsets: still instant, bounds worst case

/** Discount a single offer gives on `amount` (never more than `amount`). */
export function discountFor(offer: OfferCandidate, amount: number): number {
  if (amount <= 0) return 0;
  const raw =
    offer.kind === 'PERCENT' ? Math.round(((offer.valueBps ?? 0) * amount) / 10_000) : (offer.flatPaise ?? 0);
  const capped = offer.maxDiscountPaise !== undefined ? Math.min(raw, offer.maxDiscountPaise) : raw;
  return Math.max(0, Math.min(capped, amount));
}

/** Applies stackable offers in a fixed order (percentages first, then flats) so results are deterministic. */
function applyStack(offers: OfferCandidate[], orderAmount: number): Evaluation {
  const ordered = [...offers].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'PERCENT' ? -1 : 1;
    return (b.valueBps ?? 0) - (a.valueBps ?? 0) || a.id.localeCompare(b.id);
  });
  let remainingOrder = orderAmount;
  const applied: AppliedOffer[] = [];
  for (const offer of ordered) {
    const scope = offer.scopeAmountPaise !== undefined ? Math.min(offer.scopeAmountPaise, remainingOrder) : remainingOrder;
    const discountPaise = discountFor(offer, scope);
    if (discountPaise <= 0) continue;
    remainingOrder -= discountPaise;
    applied.push({ id: offer.id, type: offer.type, label: offer.label, discountPaise });
  }
  return { applied, totalDiscountPaise: orderAmount - remainingOrder };
}

/**
 * Picks the combination that gives the customer the biggest discount:
 *  - any subset of stackable offers, OR
 *  - one non-stackable offer on its own.
 * Ties prefer fewer offers (simpler to explain and to reverse).
 */
export function chooseBest(candidates: OfferCandidate[], orderAmount: number): Evaluation {
  if (orderAmount <= 0 || candidates.length === 0) return { applied: [], totalDiscountPaise: 0 };

  const stackable = candidates
    .filter((c) => c.stackable)
    // Keep the most promising when there are too many to enumerate.
    .sort((a, b) => discountFor(b, b.scopeAmountPaise ?? orderAmount) - discountFor(a, a.scopeAmountPaise ?? orderAmount))
    .slice(0, MAX_STACK_CANDIDATES);

  let best: Evaluation = { applied: [], totalDiscountPaise: 0 };
  const consider = (e: Evaluation) => {
    if (
      e.totalDiscountPaise > best.totalDiscountPaise ||
      (e.totalDiscountPaise === best.totalDiscountPaise && e.applied.length > 0 && e.applied.length < best.applied.length)
    ) {
      best = e;
    }
  };

  const subsets = 1 << stackable.length;
  for (let mask = 1; mask < subsets; mask++) {
    consider(applyStack(stackable.filter((_, i) => mask & (1 << i)), orderAmount));
  }
  for (const solo of candidates.filter((c) => !c.stackable)) consider(applyStack([solo], orderAmount));
  return best;
}

/** BIN prefix match for bank offers (cards are matched on the first 6-8 digits). */
export function binMatches(prefixes: readonly string[], bin: string): boolean {
  const digits = bin.replace(/\D/g, '');
  return digits.length >= 6 && prefixes.some((p) => digits.startsWith(p));
}
