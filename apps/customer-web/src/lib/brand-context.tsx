"use client";
import { createContext, useContext, type ReactNode } from "react";
import { siteFor, type Brand, type SiteIdentity } from "@/lib/brand";

const BrandContext = createContext<Brand | null>(null);

/** Gives client components the white-label brand of the site being viewed (null on Raah's own site). */
export function BrandProvider({ brand, children }: { brand: Brand | null; children: ReactNode }) {
  return <BrandContext.Provider value={brand}>{children}</BrandContext.Provider>;
}

export const useBrand = (): Brand | null => useContext(BrandContext);
export const useSite = (): SiteIdentity => siteFor(useBrand());
