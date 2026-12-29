"use client";
import { Bus, CarTaxiFront, ChevronLeft, ChevronRight, Compass, MapPin, Plane, BedDouble, Ship, TreePalm, X, ArrowRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentType } from "react";
import { Photo } from "@/components/common/media";
import { Logo } from "@/components/ui/logo";
import { track, useConsent } from "@/lib/analytics";
import { isSitePath, markPromoSeen, PROMO_ADVANCE_MS, PROMO_DELAY_MS, promoSeen, reportPromo, stepIndex, swipeStep } from "@/lib/promo";
import type { PromoIcon, PromoSlide } from "@/types/home";
import "./promo.css";

const ICONS: Record<PromoIcon, ComponentType<{ className?: string }>> = {
  flight: Plane,
  hotel: BedDouble,
  holiday: TreePalm,
  cruise: Ship,
  bus: Bus,
  cab: CarTaxiFront,
  experience: Compass,
};

/** One slide. The layout never changes; staff only supply the words and the photo. */
export function PromoSlideCard({ slide, priority, onCta }: { slide: PromoSlide; priority?: boolean; onCta?: () => void }) {
  const cta = (
    <>
      {slide.ctaLabel} <ArrowRight className="size-5" aria-hidden />
    </>
  );
  return (
    <div className="promo-slide">
      <div className="promo-photo">
        <Photo media={slide.photo} priority={priority} seed={slide.id} className="size-full" />
      </div>
      <div className="promo-logo">
        <Logo className="promo-logo-img" />
      </div>
      <div className="promo-body">
        <p className="promo-badge">
          <MapPin className="size-4" aria-hidden /> {slide.badge}
        </p>
        <h2 className="promo-headline">{slide.headline}</h2>
        {slide.subline && <p className="promo-subline">{slide.subline}</p>}
        <p className="promo-highlight">
          {slide.highlightPrefix && <span className="promo-highlight-prefix">{slide.highlightPrefix}</span>}
          <span className="promo-highlight-text">{slide.highlightText}</span>
        </p>
        {slide.perks.length > 0 && (
          <ul className="promo-perks" style={{ gridTemplateColumns: `repeat(${slide.perks.length}, minmax(0, 1fr))` }}>
            {slide.perks.map((perk, i) => {
              const Icon = ICONS[perk.icon] ?? Compass;
              return (
                <li key={i} className="promo-perk">
                  <Icon className="promo-perk-icon" aria-hidden />
                  <span>
                    <strong>{perk.title}</strong>
                    <span>{perk.value}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {isSitePath(slide.ctaUrl) ? (
          <Link href={slide.ctaUrl} className="promo-cta" onClick={onCta}>
            {cta}
          </Link>
        ) : (
          <a href={slide.ctaUrl} className="promo-cta" target="_blank" rel="noopener noreferrer" onClick={onCta}>
            {cta}
          </a>
        )}
      </div>
    </div>
  );
}

// Whether this session had already seen the popup when the page loaded. Read once and kept, so that showing the popup
// (which marks it seen) does not make it disappear again. Storage only exists in the browser, hence the external-store read.
let seenAtLoad: boolean | undefined;
const noSubscription = () => () => undefined;
const notSeenYet = () => (seenAtLoad ??= promoSeen()) === false;
const notOnServer = () => false;

/**
 * The offer popup on the home page: up to four slides, shown once per browser session a moment after the page loads
 * (and after the visitor has answered the cookie question, so the two never stack).
 */
export function PromoPopup({ slides }: { slides: PromoSlide[] }) {
  const { decided } = useConsent();
  const dialog = useRef<HTMLDialogElement>(null);
  const dragFrom = useRef<number | null>(null);
  const counted = useRef(new Set<string>());
  const fresh = useSyncExternalStore(noSubscription, notSeenYet, notOnServer);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [hold, setHold] = useState(false);
  const [moved, setMoved] = useState(false);
  const count = slides.length;
  const eligible = fresh && count > 0;

  useEffect(() => {
    if (!eligible || !decided) return;
    const t = setTimeout(() => {
      // A delayed dialog must not take focus from navigation or a form in use.
      if (promoSeen() || document.querySelector('.storefront-navbar [aria-expanded="true"], dialog[open]') ||
          document.activeElement?.matches('input, textarea, select, [contenteditable="true"]')) return;
      markPromoSeen();
      setOpen(true);
    }, PROMO_DELAY_MS);
    return () => clearTimeout(t);
  }, [eligible, decided]);

  useEffect(() => {
    const d = dialog.current;
    if (!d || !open || d.open) return;
    d.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, [open]);

  // Each slide is counted once per visit, the first time it is on screen.
  const current = slides[index];
  useEffect(() => {
    if (!open || !current || counted.current.has(current.id)) return;
    counted.current.add(current.id);
    reportPromo(current.id, "view");
    track("promo_view", { slide: current.id });
  }, [open, current]);

  // The carousel moves on by itself until the visitor takes over or points at it.
  useEffect(() => {
    if (!open || count < 2 || hold || moved || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setIndex((i) => stepIndex(i, 1, count)), PROMO_ADVANCE_MS);
    return () => clearInterval(t);
  }, [open, count, hold, moved]);

  if (!eligible) return null;

  const go = (delta: number) => {
    setMoved(true);
    setIndex((i) => stepIndex(i, delta, count));
  };
  const close = () => dialog.current?.close();

  return (
    <dialog
      ref={dialog}
      className="promo-dialog"
      aria-label="Special offers"
      onClose={() => {
        setOpen(false);
        if (current) track("promo_close", { slide: current.id });
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") go(-1);
        if (e.key === "ArrowRight") go(1);
      }}
      onMouseEnter={() => setHold(true)}
      onMouseLeave={() => setHold(false)}
      onFocus={() => setHold(true)}
      onBlur={() => setHold(false)}
    >
      <div className="promo-card" aria-roledescription="carousel">
        <div
          className="promo-viewport"
          onPointerDown={(e) => (dragFrom.current = e.clientX)}
          onPointerUp={(e) => {
            const step = dragFrom.current === null ? 0 : swipeStep(e.clientX - dragFrom.current);
            dragFrom.current = null;
            if (step) go(step);
          }}
          onPointerCancel={() => (dragFrom.current = null)}
        >
          <div className="promo-track" style={{ transform: `translateX(-${index * 100}%)` }}>
            {slides.map((slide, i) => (
              <div key={slide.id} role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${count}`} inert={i !== index} className="promo-cell">
                <PromoSlideCard
                  slide={slide}
                  priority={i === 0}
                  onCta={() => {
                    reportPromo(slide.id, "click");
                    track("promo_click", { slide: slide.id });
                    close();
                  }}
                />
              </div>
            ))}
          </div>
        </div>
        {count > 1 && (
          <div className="promo-dots" role="group" aria-label="Choose a slide">
            {slides.map((slide, i) => (
              <button key={slide.id} type="button" aria-label={`Show slide ${i + 1}`} aria-current={i === index} className="promo-dot" onClick={() => go(i - index)} />
            ))}
          </div>
        )}
      </div>
      {count > 1 && (
        <>
          <button type="button" className="promo-round promo-prev" aria-label="Previous offer" onClick={() => go(-1)}>
            <ChevronLeft className="size-6" aria-hidden />
          </button>
          <button type="button" className="promo-round promo-next" aria-label="Next offer" onClick={() => go(1)}>
            <ChevronRight className="size-6" aria-hidden />
          </button>
        </>
      )}
      <button type="button" className="promo-round promo-close" aria-label="Close offers" onClick={close}>
        <X className="size-5" aria-hidden />
      </button>
    </dialog>
  );
}
