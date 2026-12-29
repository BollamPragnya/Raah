"use client";
import { BadgePercent, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { ServiceOfferCard, ServiceOfferRules } from "@/types/offers";

const inr = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;

/** The offer's worth and conditions in plain words, e.g. ["20% off, up to ₹1,000", "7+ travellers", "Kerala only"]. */
export function offerConditions(r: ServiceOfferRules | undefined): string[] {
  if (!r) return [];
  const out: string[] = [];
  if (r.discountValue) {
    const worth = r.discountKind === "FLAT" ? `₹${r.discountValue.toLocaleString("en-IN")} off` : `${r.discountValue}% off`;
    out.push(r.maxDiscountPaise && r.discountKind !== "FLAT" ? `${worth}, up to ${inr(r.maxDiscountPaise)}` : worth);
  }
  if (r.minPax) out.push(`${r.minPax}+ travellers`);
  if (r.destinations.length) out.push(`${r.destinations.join(", ")} only`);
  if (r.packages.length) out.push("Selected packages only");
  if (r.flightScope === "DOMESTIC_ONLY") out.push("Domestic flights only");
  if (r.flightScope === "INTL_ONLY") out.push("International flights only");
  if (r.minOrderPaise > 0) out.push(`Bookings of ${inr(r.minOrderPaise)}+`);
  return out;
}

/** Whether an offer covers this holiday: its destination list and package list both have to allow it. */
export function offerCovers(r: ServiceOfferRules | undefined, trip: { destinationName?: string | null; slug: string }): boolean {
  if (!r) return false;
  const dest = (trip.destinationName ?? "").trim().toLowerCase();
  if (r.destinations.length && !r.destinations.some((d) => d.trim().toLowerCase() === dest)) return false;
  if (r.packages.length && !r.packages.some((p) => p.trim().toLowerCase() === trip.slug.toLowerCase())) return false;
  return true;
}

/**
 * What the offer saves on a trip priced per person, for the smallest group the offer allows (2, or its minimum
 * travellers). Follows the coupon's own rules (percent with its cap, or flat, and the minimum order), so the figure
 * matches the discount line the trip page shows. Null when the offer gives nothing at that size.
 */
export function offerSaving(r: ServiceOfferRules | undefined, perPersonPaise: number) {
  if (!r?.discountValue || perPersonPaise <= 0) return null;
  const travellers = Math.max(2, r.minPax ?? 0);
  const total = perPersonPaise * travellers;
  if (total < r.minOrderPaise) return null;
  let saving = r.discountKind === "FLAT" ? r.discountValue * 100 : Math.round((total * r.discountValue) / 100);
  if (r.discountKind !== "FLAT" && r.maxDiscountPaise) saving = Math.min(saving, r.maxDiscountPaise);
  saving = Math.min(saving, total);
  if (saving <= 0) return null;
  return { travellers, savingPaise: saving, perPersonPaise: perPersonPaise - Math.round(saving / travellers) };
}

/**
 * What the offer takes off a booking total (percent with its cap, or flat; nothing below the minimum order). An
 * estimate: checkout works it out on the fare before taxes, so the final figure can differ slightly.
 */
export function offerDiscountOn(r: ServiceOfferRules | undefined, totalPaise: number): number {
  if (!r?.discountValue || totalPaise <= 0 || totalPaise < r.minOrderPaise) return 0;
  let saving = r.discountKind === "FLAT" ? r.discountValue * 100 : Math.round((totalPaise * r.discountValue) / 100);
  if (r.discountKind !== "FLAT" && r.maxDiscountPaise) saving = Math.min(saving, r.maxDiscountPaise);
  return Math.max(0, Math.min(saving, totalPaise));
}

/** Whether a flight offer covers this flight: domestic-only and international-only offers check the route. */
export function offerCoversFlight(r: ServiceOfferRules | undefined, international: boolean): boolean {
  if (!r) return false;
  if (r.flightScope === "DOMESTIC_ONLY" && international) return false;
  if (r.flightScope === "INTL_ONLY" && !international) return false;
  return true;
}

/** The code the customer is carrying: ?coupon= in the link (remembered for checkout) or one saved from an offer card. */
export function readActiveCoupon(): string | undefined {
  try {
    const fromLink = new URLSearchParams(window.location.search).get("coupon")?.trim().toUpperCase();
    if (fromLink) sessionStorage.setItem("active_coupon", fromLink);
    return fromLink || sessionStorage.getItem("active_coupon")?.trim().toUpperCase() || undefined;
  } catch {
    return undefined;
  }
}

/** The live offer behind the code the customer is carrying, when it is an offer for this service. */
export function useActiveOffer(service: string) {
  const [offer, setOffer] = useState<ServiceOfferCard | null>(null);
  // Bumped when an offer card is clicked on the page already open, which is not a
  // new page, so the banner must re-read the code itself.
  const [changed, setChanged] = useState(0);
  useEffect(() => {
    const bump = () => setChanged((n) => n + 1);
    window.addEventListener(ACTIVE_OFFER_EVENT, bump);
    return () => window.removeEventListener(ACTIVE_OFFER_EVENT, bump);
  }, []);
  useEffect(() => {
    const code = readActiveCoupon();
    if (!code) return;
    let live = true;
    api<ServiceOfferCard[]>(service ? `offers/cards/${service}` : "offers/cards")
      .then((cards) => {
        if (live) setOffer(cards.find((c) => c.couponCode?.toUpperCase() === code) ?? null);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [service, changed]);
  return [offer, setOffer, changed] as const;
}

/** Fired when an offer card saves a new code, so banners already on screen pick it up. */
export const ACTIVE_OFFER_EVENT = "anytymfly:active-offer";

/**
 * Says which offer is active on this page, what it is worth and what it needs, so the customer can see the offer
 * applies here and how it is redeemed. Shows nothing when the code they carry is not an offer for this service.
 */
export function ActiveOfferBanner({ service, note, className = "" }: { service: string; note?: string; className?: string }) {
  const [offer, setOffer, changed] = useActiveOffer(service);
  const box = useRef<HTMLDivElement>(null);
  // After a card click on this same page, bring the banner (and the search under it) into view.
  useEffect(() => {
    if (changed > 0 && offer) box.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [changed, offer]);
  if (!offer?.couponCode) return null;
  const conditions = offerConditions(offer.rules);
  const remove = () => {
    try {
      sessionStorage.removeItem("active_coupon");
      sessionStorage.removeItem("active_coupon_title");
    } catch {}
    setOffer(null);
  };
  return (
    <div ref={box} role="status" className={`flex items-start gap-3 rounded-2xl border border-success/30 bg-success/10 px-4 py-3 text-sm ${className}`}>
      <BadgePercent className="mt-0.5 size-5 shrink-0 text-success" aria-hidden />
      <div className="min-w-0 flex-1 space-y-1.5">
        <p>
          <strong>Offer {offer.couponCode} is active</strong> <span className="text-muted">· {offer.title}</span>
        </p>
        {conditions.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {conditions.map((c) => (
              <li key={c} className="rounded-full border border-success/30 bg-surface px-2.5 py-0.5 text-xs font-semibold">
                {c}
              </li>
            ))}
          </ul>
        )}
        {note && <p className="text-xs text-muted">{note}</p>}
      </div>
      <button type="button" onClick={remove} aria-label={`Remove offer ${offer.couponCode}`} className="rounded-full p-1 text-muted hover:bg-surface hover:text-foreground">
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
