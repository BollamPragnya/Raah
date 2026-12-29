import { Plane, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Photo } from "@/components/common/media";
import type { DestinationSummary } from "@/types/api";

/** Full-bleed illustrated sky and mountains behind the hero. Decorative only. */
export function HeroScene() {
  return (
    <svg viewBox="0 0 1440 640" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 -z-10 size-full" aria-hidden focusable="false">
      <defs>
        <linearGradient id="hs-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8fd2f4" />
          <stop offset="0.55" stopColor="#d6eefa" />
          <stop offset="1" stopColor="#fff1e3" />
        </linearGradient>
        <radialGradient id="hs-sun" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fff4d6" stopOpacity="1" />
          <stop offset="0.35" stopColor="#ffe3b8" stopOpacity="0.7" />
          <stop offset="1" stopColor="#ffd9b0" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="hs-far" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#bfe0f2" />
          <stop offset="1" stopColor="#e3f2fa" />
        </linearGradient>
        <linearGradient id="hs-mid" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8fc8e6" />
          <stop offset="1" stopColor="#c4e3f3" />
        </linearGradient>
        <linearGradient id="hs-near" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4fa8d3" />
          <stop offset="1" stopColor="#86c6e3" />
        </linearGradient>
      </defs>

      <rect width="1440" height="640" fill="url(#hs-sky)" />
      <circle cx="1130" cy="205" r="300" fill="url(#hs-sun)" />
      <circle cx="1130" cy="205" r="62" fill="#fff7e2" />

      <g className="animate-drift" fill="#fff" opacity="0.85">
        <g transform="translate(760 120)" opacity="0.8">
          <ellipse cx="0" cy="0" rx="60" ry="15" />
          <ellipse cx="28" cy="-12" rx="34" ry="17" />
          <ellipse cx="-26" cy="-8" rx="28" ry="13" />
        </g>
        <g transform="translate(1290 330)" opacity="0.7">
          <ellipse cx="0" cy="0" rx="64" ry="16" />
          <ellipse cx="30" cy="-12" rx="36" ry="18" />
        </g>
      </g>

      <path d="M640 190 C 760 170 860 150 950 100 S 1060 40 1130 36" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 11" opacity="0.95" />
      <g transform="translate(1126 14) rotate(4)">
        <Plane x="0" y="0" width="34" height="34" fill="#fff" stroke="#0679ab" strokeWidth="1.6" />
      </g>

      <path d="M0 430 L90 382 L170 420 L290 326 L380 405 L470 360 L560 420 L690 306 L790 400 L880 350 L980 415 L1100 332 L1200 410 L1310 364 L1440 420 V640 H0Z" fill="url(#hs-far)" />
      <path d="M290 326 L262 356 L278 349 L291 362 L305 350 L322 358Z M690 306 L660 340 L677 332 L691 347 L706 333 L724 342Z M1100 332 L1074 360 L1088 353 L1101 365 L1114 354 L1129 361Z" fill="#fff" opacity="0.9" />
      <path d="M0 500 C120 450 200 440 300 470 C420 505 470 430 600 440 C740 452 800 520 940 490 C1060 465 1150 430 1260 455 C1340 472 1400 480 1440 470 V640 H0Z" fill="url(#hs-mid)" />
      <path d="M0 565 C160 524 300 544 460 568 C640 596 760 542 920 548 C1100 554 1250 592 1440 544 V640 H0Z" fill="url(#hs-near)" />
      <path d="M0 612 C200 588 420 602 640 614 C900 628 1120 598 1440 608 V640 H0Z" className="fill-background" />
    </svg>
  );
}

const POSITIONS = ["left-0 top-0 w-48 -rotate-5", "right-0 top-16 w-52 rotate-4", "bottom-0 left-10 w-56 -rotate-2"];

/** Up to three destinations as tilted postcards beside the hero copy. */
export function HeroPostcards({ destinations }: { destinations: DestinationSummary[] }) {
  if (destinations.length === 0) return null;
  return (
    <div className="relative mx-auto hidden h-[26rem] w-full max-w-md lg:block" aria-label="Featured destinations">
      {destinations.slice(0, 3).map((d, i) => (
        <Link key={d.id} href={`/destinations/${d.slug}`} className={`group absolute z-10 rounded-3xl bg-white p-2.5 shadow-lift transition duration-300 hover:z-20 hover:-translate-y-1.5 hover:rotate-0 ${POSITIONS[i]}`}>
          <Photo media={d.image} seed={d.slug} className="aspect-[5/4] w-full rounded-2xl" />
          <p className="px-1.5 pb-1 pt-2.5 text-sm font-bold leading-tight text-foreground">
            <span className="block truncate">{d.name}</span>
            <span className="block truncate text-xs font-medium text-muted">{d.region ?? d.country}</span>
          </p>
        </Link>
      ))}
      <div className="absolute -right-4 bottom-2 z-20 flex animate-glide items-center gap-3 rounded-2xl bg-white px-4 py-3 shadow-lift">
        <span className="flex size-9 items-center justify-center rounded-full bg-success-soft text-success">
          <ShieldCheck className="size-5" aria-hidden />
        </span>
        <p className="text-sm font-bold leading-tight">
          Taxes shown up front
          <span className="block text-xs font-medium text-muted">No surprises at checkout</span>
        </p>
      </div>
    </div>
  );
}
