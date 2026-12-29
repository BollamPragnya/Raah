"use client";
import { BrandLoader, type BrandLoaderProps } from "@/components/common/brand-loader";

/** Loading screen for Holidays: the brand loader with the holiday message. */
export const HolidayLoader = (p: Omit<BrandLoaderProps, "title" | "subtitle" | "leaving">) => (
  <BrandLoader title="Preparing your next holiday…" subtitle="Finding the best stays and experiences" {...p} />
);
