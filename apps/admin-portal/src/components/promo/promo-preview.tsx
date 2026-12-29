"use client";
import { ArrowRight, BedDouble, Bus, CarTaxiFront, Compass, MapPin, Plane, Ship, TreePalm } from "lucide-react";
import { useEffect, useRef, useState, type ComponentType } from "react";
import "./promo-preview.css";

export type PerkIcon = "flight" | "hotel" | "holiday" | "cruise" | "bus" | "cab" | "experience";

export const PERK_ICONS: Array<[PerkIcon, string]> = [
  ["flight", "Flight"],
  ["hotel", "Hotel"],
  ["holiday", "Holiday"],
  ["cruise", "Cruise"],
  ["bus", "Bus"],
  ["cab", "Cab"],
  ["experience", "Experience"],
];

const ICONS: Record<PerkIcon, ComponentType<{ className?: string }>> = { flight: Plane, hotel: BedDouble, holiday: TreePalm, cruise: Ship, bus: Bus, cab: CarTaxiFront, experience: Compass };

export interface PreviewSlide {
  badge: string;
  headline: string;
  subline: string;
  highlightPrefix: string;
  highlightText: string;
  perks: Array<{ icon: PerkIcon; title: string; value: string }>;
  ctaLabel: string;
  photoUrl?: string;
}

const WIDTH = 1000;
const HEIGHT = 540;

/**
 * The popup as visitors see it on a wide screen, drawn at its real size and scaled down to fit the space. This mirrors
 * the storefront's PromoSlideCard (apps/customer-web/src/components/promo): change the design in both places.
 */
export function PromoPreview({ slide }: { slide: PreviewSlide }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, el.clientWidth / WIDTH));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <div ref={box} className="w-full overflow-hidden rounded-2xl border border-border bg-surface-2" style={{ height: HEIGHT * scale }}>
      <div className="pp" style={{ width: WIDTH, height: HEIGHT, transform: `scale(${scale})`, transformOrigin: "top left" }} aria-label="Preview of the popup">
        <div className="pp-photo">
          {slide.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- a preview straight from storage
            <img src={slide.photoUrl} alt="" />
          ) : (
            <div className="pp-nophoto">Choose a photo</div>
          )}
        </div>
        <div className="pp-logo">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small static logo */}
          <img src="/raah-logo.svg" alt="" />
        </div>
        <div className="pp-body">
          <p className="pp-badge">
            <MapPin className="size-4" aria-hidden /> {slide.badge || "Badge"}
          </p>
          <h2 className="pp-headline">{slide.headline || "Headline"}</h2>
          {slide.subline && <p className="pp-subline">{slide.subline}</p>}
          <p className="pp-highlight">
            {slide.highlightPrefix && <span className="pp-highlight-prefix">{slide.highlightPrefix}</span>}
            <span className="pp-highlight-text">{slide.highlightText || "Offer"}</span>
          </p>
          {slide.perks.length > 0 && (
            <ul className="pp-perks" style={{ gridTemplateColumns: `repeat(${slide.perks.length}, minmax(0, 1fr))` }}>
              {slide.perks.map((perk, i) => {
                const Icon = ICONS[perk.icon] ?? Compass;
                return (
                  <li key={i} className="pp-perk">
                    <Icon className="pp-perk-icon" aria-hidden />
                    <span>
                      <strong>{perk.title}</strong>
                      <span>{perk.value}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <span className="pp-cta">
            {slide.ctaLabel || "Button"} <ArrowRight className="size-5" aria-hidden />
          </span>
        </div>
      </div>
    </div>
  );
}
