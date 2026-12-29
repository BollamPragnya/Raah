"use client";

import { useEffect, useState, type ComponentType } from "react";
import {
  X,
  Copy,
  Check,
  Clock,
  ShieldCheck,
  Tag,
  ArrowRight,
  Sparkles,
  Plane,
  Building2,
  Ship,
  Palmtree,
  Bus,
  Car,
  Compass,
  Ticket,
  MapPin,
} from "lucide-react";
import type { ServiceOfferCard } from "@/types/offers";
import { offerConditions } from "./active-offer-banner";
import { imageCrossOrigin } from "@/components/common/media";

const SERVICE_ICONS: Record<string, ComponentType<{ className?: string }>> = {
  holidays: Palmtree,
  experiences: Sparkles,
  events: Ticket,
};

const SERVICE_FALLBACKS: Record<string, string> = {
  holidays: "/images/holiday-tropical-banner.webp",
  experiences: "/images/experiences-banner.webp",
  events: "/images/experiences-banner.webp",
};


interface OfferDetailsDrawerProps {
  offer: ServiceOfferCard | null;
  onClose: () => void;
  onApplyAndBook: (offer: ServiceOfferCard, targetUrl?: string) => void;
  fallbackService?: string;
}

export function OfferDetailsDrawer({
  offer,
  onClose,
  onApplyAndBook,
  fallbackService,
}: OfferDetailsDrawerProps) {
  const [copied, setCopied] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [offer?.id]);

  useEffect(() => {
    if (!offer) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "";
    };
  }, [offer, onClose]);

  if (!offer) return null;

  const rawKey = (offer.service || fallbackService || "flights").toLowerCase().replace(/[- ]/g, "_");
  const ServiceIcon = SERVICE_ICONS[rawKey] ?? Plane;
  const fallbackImg = SERVICE_FALLBACKS[rawKey] ?? "/images/holiday-tropical-banner.webp";

  const rawSource = offer.image?.variants?.[0]?.webp ?? (offer.image?.loops?.length ? undefined : offer.image?.url);
  const photoUrl = !imgFailed && rawSource ? rawSource : fallbackImg;

  const conditions = offerConditions(offer.rules);

  const handleCopyCode = () => {
    if (!offer.couponCode || !navigator.clipboard) return;
    void navigator.clipboard.writeText(offer.couponCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  const formattedExpiry = offer.endsAt
    ? new Date(offer.endsAt).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata",
      })
    : null;

  const defaultTerms = [
    "Applicable on all bookings made directly on Raah platform.",
    offer.couponCode
      ? `Apply promo code ${offer.couponCode} during checkout to redeem the discount.`
      : "Discount is automatically applied on eligible bookings.",
    "Offer valid for a limited period and subject to availability.",
    "Cannot be clubbed with any other bank or corporate discount code unless specified.",
    "Standard Raah booking, amendment and cancellation policies apply.",
  ];

  const termsList = offer.terms && offer.terms.length > 0 ? offer.terms : defaultTerms;

  return (
    <div className="offer-drawer-portal" role="dialog" aria-modal="true" aria-labelledby="offer-drawer-title">
      {/* Dimmed backdrop */}
      <div className="offer-drawer-backdrop" onClick={onClose} aria-hidden />

      {/* Slide-in panel */}
      <div className="offer-drawer-panel">
        {/* Top Header */}
        <div className="offer-drawer-head">
          <div className="offer-drawer-service-badge">
            <ServiceIcon className="size-4 text-[#0265d3]" aria-hidden />
            <span className="capitalize">{offer.service.replace("_", " ")} Offer</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close offer details"
            className="offer-drawer-close"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="offer-drawer-content">
          {/* Banner Hero with crisp fallback protection */}
          <div className="offer-drawer-hero">
            <img
              key={imgFailed ? "fallback" : "remote"}
              src={photoUrl}
              alt={offer.title}
              crossOrigin={imgFailed ? undefined : imageCrossOrigin(photoUrl)}
              onError={() => setImgFailed(true)}
              className="offer-drawer-hero-img"
            />
            <div className="offer-drawer-hero-overlay" />
            {offer.highlight && (
              <span className="offer-drawer-highlight">
                <Tag className="size-3" aria-hidden />
                {offer.highlight}
              </span>
            )}
          </div>

          {/* Title & Description */}
          <div className="offer-drawer-section">
            <h2 id="offer-drawer-title" className="offer-drawer-title">
              {offer.title}
            </h2>
            {offer.subtitle && (
              <p className="offer-drawer-subtitle">{offer.subtitle}</p>
            )}
            {offer.description && (
              <p className="offer-drawer-description">{offer.description}</p>
            )}
          </div>

          {/* Interactive Coupon Box */}
          {offer.couponCode && (
            <div className="offer-drawer-coupon-box">
              <div className="offer-drawer-coupon-info">
                <span className="offer-drawer-coupon-label">PROMO CODE</span>
                <span className="offer-drawer-coupon-code">{offer.couponCode}</span>
              </div>
              <button
                type="button"
                onClick={handleCopyCode}
                className={`offer-drawer-copy-btn ${copied ? "is-copied" : ""}`}
              >
                {copied ? (
                  <>
                    <Check className="size-4 stroke-[2.5]" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="size-4" />
                    <span>Copy Code</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* What the offer gives and who it is for, read from the coupon checkout applies. */}
          {conditions.length > 0 && (
            <div className="offer-drawer-curated">
              <h3 className="offer-drawer-curated-title">
                <MapPin className="size-4 text-[#0265d3]" aria-hidden />
                <span>What this offer gives</span>
              </h3>
              <ul className="flex flex-wrap gap-2">
                {conditions.map((c) => (
                  <li key={c} className="rounded-full border border-border bg-surface px-3 py-1 text-xs font-semibold">{c}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Expiration Banner */}
          {formattedExpiry && (
            <div className="offer-drawer-validity">
              <Clock className="size-4 text-amber-600 shrink-0" aria-hidden />
              <span>Valid until {formattedExpiry} (limited period offer)</span>
            </div>
          )}

          {/* Terms & Conditions */}
          <div className="offer-drawer-terms">
            <h3 className="offer-drawer-terms-title">
              <ShieldCheck className="size-4 text-slate-700" aria-hidden />
              Terms & Conditions
            </h3>
            <ul className="offer-drawer-terms-list">
              {termsList.map((term, i) => (
                <li key={i} className="offer-drawer-term-item">
                  <span className="offer-drawer-term-bullet" />
                  <span>{term}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Sticky Action Footer */}
        <div className="offer-drawer-foot">
          <button
            type="button"
            onClick={() => onApplyAndBook(offer)}
            className="offer-drawer-cta-btn"
          >
            <span>{offer.couponCode ? `Apply ${offer.couponCode} & View Deals` : (offer.ctaLabel ?? "View Deals")}</span>
            <ArrowRight className="size-4" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}
