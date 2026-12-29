import {
  BadgePercent,
  CalendarCheck,
  Globe2,
  Headphones,
  LockKeyhole,
  ShieldCheck,
  Ship,
  Sparkles,
  Star,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

type Kind = "hotels" | "flights" | "cruises";

const BADGES: Record<Kind, Array<[LucideIcon, string, string]>> = {
  hotels: [
    [ShieldCheck, "Best price guarantee", "Great deals"],
    [Globe2, "Wide selection", "Worldwide"],
    [CalendarCheck, "Free cancellation", "On selected hotels"],
    [Headphones, "24/7 support", "We're here to help"],
  ],
  flights: [
    [Zap, "Live fares", "Re-checked before you pay"],
    [BadgePercent, "Taxes included", "No surprises at checkout"],
    [LockKeyhole, "Secure payments", "Cards, UPI and net banking"],
    [Headphones, "24/7 support", "We're here to help"],
  ],
  cruises: [
    [Ship, "Top cruise lines", "Global selection"],
    [Star, "Best price tracking", "Weekly fare updates"],
    [Headphones, "Easy booking", "24/7 support"],
    [Sparkles, "Trusted by travelers", "Worldwide"],
  ],
};

/** Deep-blue banner that opens the hotel, flight and cruise search pages: headline, a line of context and four reassurance badges. */
export function SearchHero({
  kind,
  eyebrow,
  title,
  subtitle,
  children,
}: {
  kind: Kind;
  eyebrow: string;
  title: string;
  subtitle: string;
  children?: ReactNode;
}) {
  return (
    <section className="relative isolate mb-8 overflow-hidden rounded-[2rem] bg-gradient-to-br from-[#06284f] via-[#0b4a86] to-[#1b8ac4] text-white shadow-card">
      <svg
        viewBox="0 0 800 300"
        preserveAspectRatio="xMaxYMax slice"
        className="pointer-events-none absolute inset-0 -z-10 h-full w-full opacity-90"
        aria-hidden
        focusable="false"
      >
        <circle cx="640" cy="80" r="46" fill="#ffd9a0" opacity="0.9" />
        <circle cx="640" cy="80" r="86" fill="#ffd9a0" opacity="0.18" />
        <path
          d="M0 300 C140 250 260 270 400 255 S650 215 800 250 V300Z"
          fill="#0e6aa8"
          opacity="0.55"
        />
        <path
          d="M0 300 C160 270 300 285 440 275 S680 250 800 275 V300Z"
          fill="#1b8ac4"
          opacity="0.6"
        />
      </svg>
      <div className="px-6 pb-6 pt-9 sm:px-10 sm:pt-12">
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-[#ffd9a0]">
          {eyebrow}
        </p>
        <h1 className="max-w-2xl text-3xl font-extrabold tracking-tight sm:text-5xl">
          {title}
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-7 text-white/85 sm:text-lg">
          {subtitle}
        </p>
        {children && <div className="mt-5">{children}</div>}
      </div>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-white/15 bg-[#04203f]/40 px-6 py-5 backdrop-blur-sm sm:px-10 lg:grid-cols-4">
        {BADGES[kind].map(([Icon, head, sub]) => (
          <li key={head} className="flex items-center gap-3">
            <Icon
              className="size-8 shrink-0 text-[#ffd9a0]"
              strokeWidth={1.6}
              aria-hidden
            />
            <span className="leading-tight">
              <span className="block text-sm font-bold">{head}</span>
              <span className="block text-xs text-white/70">{sub}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
