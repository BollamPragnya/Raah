import "./offer-price.css";

/** Whole rupees: an offer price reads as ₹42,856, not ₹42,856.14. */
const inr = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;

/**
 * The price before and after an offer, the same on every card that shows one: the old price struck through with the
 * code beside it, the new price large, and what the customer saves.
 */
export function OfferPrice({
  wasPaise,
  nowPaise,
  code,
  saving,
  align = "start",
  compact = false,
}: {
  wasPaise: number;
  nowPaise: number;
  code: string;
  /** e.g. "₹143 per person (₹1,000 for 7 travellers)". Defaults to the difference. */
  saving?: string;
  /** md-center: left-aligned on phones, centred from tablet width up (the flight price column). */
  align?: "start" | "center" | "md-center";
  compact?: boolean;
}) {
  return (
    <div className={`offer-price${align === "center" ? " op-center" : align === "md-center" ? " op-md-center" : ""}${compact ? " op-compact" : ""}`}>
      <p className="op-was">
        <s aria-label={`Was ${inr(wasPaise)}`}>{inr(wasPaise)}</s>
        <i className="op-code not-italic">{code}</i>
      </p>
      <p className="op-now">{inr(nowPaise)}</p>
      <p className="op-save">You save {saving ?? inr(wasPaise - nowPaise)}</p>
    </div>
  );
}

export { inr as offerRupees };
