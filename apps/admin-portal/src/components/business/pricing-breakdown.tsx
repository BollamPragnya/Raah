import { rupees } from "@/lib/format";
import type { Pricing } from "@/lib/quotations";

/**
 * How a lead-based partner's price is built, line by line, so booking value, supplier cost and each side's margin are
 * never confused:  supplier + Raah markup = your price;  your price + your markup - discount = what the customer pays.
 */
export function PricingBreakdown({ p, allowed }: { p: Pricing; allowed?: { minPaise: number; maxPaise: number | null } }) {
  const row = (label: string, value: string, opts: { strong?: boolean; muted?: boolean; hint?: string } = {}) => (
    <div className={`flex items-baseline justify-between gap-4 border-b border-border/70 py-2 text-sm ${opts.muted ? "text-muted" : ""}`}>
      <dt>{label}{opts.hint && <small className="block text-xs text-muted">{opts.hint}</small>}</dt>
      <dd className={opts.strong ? "text-base font-extrabold" : "font-semibold"}>{value}</dd>
    </div>
  );
  const margin = p.yourMarginPaise ?? p.partnerMarkupPaise - p.discountPaise;
  return (
    <dl>
      {row("Supplier price", rupees(p.supplierBasePaise), { muted: true, hint: "What the supplier is paid" })}
      {row("+ Raah markup", rupees(p.anytymflyMarkupPaise), { muted: true })}
      {row("= Raah price to you", rupees(p.partnerPricePaise), { strong: true, hint: "The lowest you can sell for" })}
      {row("+ Your markup", rupees(p.partnerMarkupPaise), { hint: allowed ? `Allowed: ${rupees(allowed.minPaise)} to ${allowed.maxPaise === null ? "no limit" : rupees(allowed.maxPaise)}` : undefined })}
      {p.discountPaise > 0 && row("− Discount you give", rupees(p.discountPaise))}
      {row("= Customer pays", rupees(p.customerPricePaise), { strong: true, hint: `Includes GST of ${rupees(p.taxPaise)}` })}
      <div className="mt-3 flex items-baseline justify-between rounded-xl bg-success-soft px-4 py-3 text-success">
        <dt className="text-sm font-bold">Your margin</dt>
        <dd className="text-lg font-extrabold">{rupees(margin)}</dd>
      </div>
      <p className="mt-2 text-xs text-muted">You earn this once the trip is completed. If the booking is cancelled, your margin is reduced in the same proportion as any refund.</p>
    </dl>
  );
}
