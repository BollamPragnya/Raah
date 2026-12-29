"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  Plane,
  Building2,
  Ship,
  Palmtree,
  Bus,
  Car,
  Compass,
  Sparkles,
  Ticket,
  Clock,
  ArrowRight,
  Info,
} from "lucide-react";
import type { ServiceOfferCard } from "@/types/offers";
import { reportOfferClick, reportOffersSeen } from "@/lib/offer-cards";
import { imageCrossOrigin } from "@/components/common/media";
import { OfferDetailsDrawer } from "./offer-details-drawer";
import { ACTIVE_OFFER_EVENT } from "./active-offer-banner";
import "./offer-strip.css";

interface ServiceTheme {
  label: string;
  tag: string;
  icon: ComponentType<{ className?: string }>;
  fallback: string;
  badgeBg: string;
  accentColor: string;
  targetPath: string;
}

const SERVICE_THEMES: Record<string, ServiceTheme> = {
  holidays: {
    label: "Holidays",
    tag: "Holiday Deal",
    icon: Palmtree,
    fallback: "/images/holiday-tropical-banner.webp",
    badgeBg: "#ea580c",
    accentColor: "#ea580c",
    targetPath: "/search?type=package",
  },
  experiences: {
    label: "Experiences",
    tag: "Experience Deal",
    icon: Sparkles,
    fallback: "/images/experiences-banner.webp",
    badgeBg: "#7c3aed",
    accentColor: "#7c3aed",
    targetPath: "/search?type=experience",
  },
  events: {
    label: "Events",
    tag: "Event Pass",
    icon: Ticket,
    fallback: "/images/experiences-banner.webp",
    badgeBg: "#6366f1",
    accentColor: "#6366f1",
    targetPath: "/events",
  },
};

/** Days left, so a card can say "Ends in 3 days" without re-rendering every second. */
function endsIn(endsAt: string | null): string | null {
  if (!endsAt) return null;
  const ms = new Date(endsAt).getTime() - Date.now();
  if (ms <= 0) return null;
  const days = Math.ceil(ms / 86_400_000);
  if (days <= 1) return "Ends today";
  if (days <= 14) return `Ends in ${days} days`;
  return null;
}

/**
 * Enterprise OTA Action: Navigates directly to the specific flight deal, holiday package,
 * cruise sailing, or hotel stay with the offer coupon code pre-loaded.
 */
export function executeOfferAction(
  offer: ServiceOfferCard,
  currentPathname: string,
  router: { push: (url: string) => void },
  onCloseDrawer?: () => void,
  targetUrl?: string
) {
  reportOfferClick(offer.id);

  if (offer.couponCode && typeof window !== "undefined") {
    try {
      sessionStorage.setItem("active_coupon", offer.couponCode);
      sessionStorage.setItem("active_coupon_title", offer.title);
    } catch {}
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(offer.couponCode);
    }
    window.dispatchEvent(new Event(ACTIVE_OFFER_EVENT));
  }

  if (onCloseDrawer) onCloseDrawer();

  // 1. Direct navigation if explicit targetUrl is passed (e.g. from a curated trip route)
  if (targetUrl) {
    router.push(targetUrl);
    return;
  }

  // Always the offer's own link (the admin's button link, or the service page the API built for it, already
  // filtered by destination or package), with the code carried along so the next page can apply it.
  const dest = offer.href || "/offers";
  const url = offer.couponCode && !/[?&]coupon=/.test(dest)
    ? `${dest}${dest.includes("?") ? "&" : "?"}coupon=${encodeURIComponent(offer.couponCode)}`
    : dest;
  router.push(url);
}

/** Individual offer card: robust horizontal flex layout, MakeMyTrip drawer trigger, and interactive coupon pill. */
function OfferCardItem({
  offer,
  fallbackService,
  onOpenDetails,
  onAction,
}: {
  offer: ServiceOfferCard;
  fallbackService?: string;
  onOpenDetails: (offer: ServiceOfferCard) => void;
  onAction: (offer: ServiceOfferCard) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const rawKey = (offer.service || fallbackService || "flights").toLowerCase().replace(/[- ]/g, "_");
  const theme = SERVICE_THEMES[rawKey] ?? SERVICE_THEMES.holidays!;
  const Icon = theme.icon;

  const rawSource = offer.image?.variants?.[0]?.webp ?? (offer.image?.loops?.length ? undefined : offer.image?.url);
  const photoUrl = !imgFailed && rawSource ? rawSource : theme.fallback;

  const ends = endsIn(offer.endsAt);

  return (
    <article className="offer-card-item">
      {/* Left Column: Visual Photography Stub (Click opens Drawer) */}
      <div
        className="offer-card-media"
        onClick={() => onOpenDetails(offer)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpenDetails(offer);
          }
        }}
        aria-label={`View details for ${offer.title}`}
      >
        <img
          key={imgFailed ? "fallback" : "remote"}
          src={photoUrl}
          alt={offer.title}
          crossOrigin={imageCrossOrigin(photoUrl)}
          onError={() => setImgFailed(true)}
          className="offer-card-img"
          loading="lazy"
        />
        <div className="offer-card-overlay" />

        {/* Ambient Service Watermark */}
        <Icon className="offer-card-watermark" aria-hidden />

        {/* Highlight Discount Badge */}
        {offer.highlight && (
          <span
            className="offer-card-badge"
            style={{ backgroundColor: theme.badgeBg }}
          >
            {offer.highlight}
          </span>
        )}
      </div>

      {/* Right Column: Complete Body Content */}
      <div className="offer-card-body">
        <div className="offer-card-info">
          {/* Service Tag & Details Pill */}
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="offer-card-service-tag">
              <Icon className="size-3 text-[#0265d3]" aria-hidden />
              <span>{theme.tag}</span>
            </div>
            <button
              type="button"
              onClick={() => onOpenDetails(offer)}
              className="offer-card-terms-trigger"
              title="View offer details & terms"
            >
              <Info className="size-3" aria-hidden />
              <span>T&Cs</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onOpenDetails(offer)}
            className="offer-card-title-btn"
          >
            <h3 className="offer-card-title">{offer.title}</h3>
          </button>

          {offer.subtitle && (
            <p className="offer-card-sub">{offer.subtitle}</p>
          )}
        </div>

        {/* Footer: Coupon Code & Smart Action Button */}
        <div className="offer-card-foot">
          {offer.couponCode ? (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (navigator.clipboard) {
                  void navigator.clipboard.writeText(offer.couponCode!);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }
              }}
              aria-label={copied ? `Copied code ${offer.couponCode}` : `Copy coupon code ${offer.couponCode}`}
              title="Click to copy coupon code"
              className={`offer-coupon-pill ${copied ? "is-copied" : ""}`}
            >
              <span className="offer-coupon-label">CODE</span>
              <span className="offer-coupon-code">{offer.couponCode}</span>
              {copied ? (
                <span className="offer-coupon-copied">
                  <Check className="size-3.5 stroke-[2.5]" aria-hidden />
                  COPIED
                </span>
              ) : (
                <Copy className="size-3.5 text-slate-400" aria-hidden />
              )}
            </button>
          ) : (
            <div />
          )}

          <div className="offer-card-actions">
            {ends && (
              <span className="offer-card-ends">
                <Clock className="size-3 text-amber-600" aria-hidden />
                {ends}
              </span>
            )}
            <button
              type="button"
              onClick={() => onAction(offer)}
              className="offer-card-cta"
            >
              <span>{offer.ctaLabel ?? "Book now"}</span>
              <ArrowRight className="size-3.5" aria-hidden />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

/**
 * Enterprise MakeMyTrip-grade Offer Strip.
 * Respects individual service page layouts with standard headers, fluid flex cards,
 * interactive Slide-in Drawer, and context-aware redirection with smooth search scroll.
 */
export function OfferStrip({
  homeGrid = false,
  offers,
  title = "Offers for you",
  subtitle,
  seeAll,
  service,
}: {
  homeGrid?: boolean;
  offers: ServiceOfferCard[];
  title?: string;
  subtitle?: string;
  seeAll?: string;
  service?: string;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const pathname = usePathname();
  const [scroll, setScroll] = useState({ start: true, end: true });
  const [selectedOffer, setSelectedOffer] = useState<ServiceOfferCard | null>(null);

  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    const read = () =>
      setScroll({
        start: el.scrollLeft < 8,
        end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 8,
      });
    read();
    el.addEventListener("scroll", read, { passive: true });
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", read);
      observer.disconnect();
    };
  }, [offers.length]);

  useEffect(() => {
    if (!offers.length) return;
    const ids = offers.map((o) => o.id);
    const timer = setTimeout(() => reportOffersSeen(ids), 1200);
    return () => clearTimeout(timer);
  }, [offers]);

  if (offers.length === 0) return null;

  const nudge = (by: number) =>
    rail.current?.scrollBy({
      left: by * Math.max(320, rail.current.clientWidth * 0.75),
      behavior: "smooth",
    });

  const isMultiple = offers.length > 1;

  const handleAction = (offer: ServiceOfferCard, targetUrl?: string) => {
    executeOfferAction(offer, pathname || "", router, () => setSelectedOffer(null), targetUrl);
  };

  if (homeGrid) return (
    <section className="dis-block">
      <div className="dis-label"><h2>Current offers</h2><Link href={seeAll ?? "/offers"}>All offers <ArrowRight /></Link></div>
      <div className="dis-offers">
        {offers.map((offer) => <button key={offer.id} onClick={() => setSelectedOffer(offer)}>
          <small>{offer.highlight || offer.service}</small>
          <strong>{offer.title}</strong>
          <span>{offer.couponCode || "Offer details"} <ArrowRight /></span>
        </button>)}
      </div>
      <OfferDetailsDrawer offer={selectedOffer} fallbackService={service} onClose={() => setSelectedOffer(null)} onApplyAndBook={handleAction} />
    </section>
  );

  return (
    <>
      <section className="offer-strip" aria-labelledby="offer-strip-title">
        {/* Standard Header matching the service page template */}
        <div className="offer-strip-head">
          <div>
            <h2 id="offer-strip-title" className="offer-strip-title">
              {title}
            </h2>
            {subtitle && <p className="offer-strip-sub">{subtitle}</p>}
          </div>
          <div className="offer-strip-actions">
            {seeAll && (
              <Link href={seeAll} className="offer-strip-all">
                See all
              </Link>
            )}
            {isMultiple && (
              <>
                <button
                  type="button"
                  aria-label="Previous offers"
                  disabled={scroll.start}
                  onClick={() => nudge(-1)}
                  className="offer-strip-nudge"
                >
                  <ChevronLeft className="size-4" aria-hidden />
                </button>
                <button
                  type="button"
                  aria-label="Next offers"
                  disabled={scroll.end}
                  onClick={() => nudge(1)}
                  className="offer-strip-nudge"
                >
                  <ChevronRight className="size-4" aria-hidden />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Cards Presentation: Single Card or Carousel Rail */}
        {isMultiple ? (
          <div
            ref={rail}
            className="offer-strip-rail"
            tabIndex={0}
            role="list"
            aria-label={title}
          >
            {offers.map((o) => (
              <div key={o.id} role="listitem" className="offer-strip-item">
                <OfferCardItem
                  offer={o}
                  fallbackService={service}
                  onOpenDetails={setSelectedOffer}
                  onAction={handleAction}
                />
              </div>
            ))}
          </div>
        ) : (
          <div className="offer-strip-single">
            <OfferCardItem
              offer={offers[0]!}
              fallbackService={service}
              onOpenDetails={setSelectedOffer}
              onAction={handleAction}
            />
          </div>
        )}
      </section>

      {/* MakeMyTrip Enterprise Details Drawer */}
      <OfferDetailsDrawer
        offer={selectedOffer}
        fallbackService={service}
        onClose={() => setSelectedOffer(null)}
        onApplyAndBook={handleAction}
      />
    </>
  );
}
