"use client";

import { useEffect, useState } from "react";
import { BrandLoader } from "@/components/common/brand-loader";

/** Keep mounted and pass `active` to fade out over the newly available results. */
export function StayLoader({ active = true, fullScreen = false, className }: { active?: boolean; fullScreen?: boolean; className?: string }) {
  const [visible, setVisible] = useState(active);
  const [previousActive, setPreviousActive] = useState(active);
  if (previousActive !== active) {
    setPreviousActive(active);
    if (active) setVisible(true);
  }
  useEffect(() => {
    if (active || !visible) return;
    // Only the exit transition lasts 180ms; requests and results are never delayed.
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180;
    const timer = window.setTimeout(() => setVisible(false), duration);
    return () => window.clearTimeout(timer);
  }, [active, visible]);
  if (!visible) return null;
  return (
    <BrandLoader
      title="Finding your perfect stay..."
      subtitle="Checking available stays and accommodation options"
      fullScreen={fullScreen}
      leaving={!active}
      className={className}
    />
  );
}
