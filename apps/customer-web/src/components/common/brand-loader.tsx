"use client";
import { RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { FullPageLoader } from "@/components/common/full-page-loader";
import { Button, cx } from "@/components/ui/kit";
import "./brand-loader.css";

const RED = "#F04438";
const PALE = "#BCDCF7";

/** The ring the plane flies round, in the scene's 100 x 100 box. */
const C = { x: 50, y: 50, r: 46 };

/** The logo floats in the middle of a turning route ring while a small plane circles it. Pure SVG and CSS. */
function LogoScene() {
  return (
    <div className="brl-art" aria-hidden>
      <svg viewBox="0 0 100 100" className="brl-ring" focusable="false">
        <g className="brl-turn" fill="none" strokeLinecap="round" strokeWidth="1.6">
          <circle cx={C.x} cy={C.y} r={C.r} pathLength={100} stroke={RED} strokeOpacity="0.8" strokeDasharray="14 36" />
          <circle cx={C.x} cy={C.y} r={C.r} pathLength={100} stroke={PALE} strokeDasharray="22 28" strokeDashoffset="-19" />
        </g>
        <g className="brl-orbit">
          {/* dotted trail behind the plane, ending just short of its tail */}
          <path
            d={`M${C.x - 22} ${C.y - 40.4} A${C.r} ${C.r} 0 0 1 ${C.x - 3} ${C.y - C.r + 0.1}`}
            fill="none"
            stroke={RED}
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeDasharray="0.1 2.8"
          />
          <path
            transform={`translate(${C.x + 3} ${C.y - C.r}) scale(0.42)`}
            d="M10 0 L-1 -2 L-6 -9.5 L-8.6 -9.5 L-6 -2 L-10 -1.8 L-12 -5 L-13.8 -5 L-12.6 0 L-13.8 5 L-12 5 L-10 1.8 L-6 2 L-8.6 9.5 L-6 9.5 L-1 2 Z"
            fill={RED}
          />
        </g>
      </svg>
      <span className="brl-shadow" />
      {/* eslint-disable-next-line @next/next/no-img-element -- the same small static logo as the header; next/image adds nothing here */}
      <img
        src="/raah-logo.svg"
        alt=""
        width={480}
        height={311}
        className="brl-logo"
      />
    </div>
  );
}

export interface BrandLoaderProps {
  /** Main line, e.g. "Searching flights…". */
  title: string;
  /** Smaller supporting line under the title. */
  subtitle: string;
  /** Cover the whole viewport, header and footer included, and take over the page until unmounted. */
  fullScreen?: boolean;
  /** Full screen only: fade the screen out, for a loader that stays mounted briefly after its request settles. */
  leaving?: boolean;
  /** Offered once the request is taking unusually long. */
  onRetry?: () => void;
  /** After this long the loader says the request is slow instead of animating silently. */
  slowAfterMs?: number;
  className?: string;
}

/**
 * The site's one loading screen: the Raah logo in an animated route ring, a status line and pulsing dots. Every
 * category loader renders this with its own message. Mount it while a request or page is loading and unmount it when
 * it settles; it holds no data and its only timer is the one-time "taking longer" notice.
 */
export function BrandLoader({
  title,
  subtitle,
  fullScreen = false,
  leaving = false,
  onRetry,
  slowAfterMs = 20_000,
  className,
}: BrandLoaderProps) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), slowAfterMs);
    return () => clearTimeout(t);
  }, [slowAfterMs]);

  const loader = (
    <div role="status" aria-live="polite" className={cx("brl", className)}>
      <LogoScene />
      <p className="brl-title">{title}</p>
      <p className="brl-sub">{subtitle}</p>
      <div className="brl-dots" aria-hidden>
        <span />
        <span />
        <span />
      </div>
      {slow && (
        <div className="brl-slow">
          <p>This is taking longer than usual.</p>
          {onRetry && (
            <Button variant="secondary" onClick={onRetry}>
              <RefreshCw className="size-4" aria-hidden /> Try again
            </Button>
          )}
        </div>
      )}
    </div>
  );
  return fullScreen ? <FullPageLoader className={cx(leaving && "brl-leaving")}>{loader}</FullPageLoader> : loader;
}
