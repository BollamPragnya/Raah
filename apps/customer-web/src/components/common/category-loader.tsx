"use client";
import { HolidayLoader } from "@/components/common/suitcase-loader";
import { ExperienceLoader, isExperienceKind } from "@/components/experiences/experience-loader";
import { SoloLoader } from "@/components/experiences/solo-loader";
import { TrekkingLoader } from "@/components/experiences/trekking-loader";
import { JourneyLoader } from "@/components/ui/journey-loader";

/** Names that mark something as a trek: anything called a trek, plus the featured Western Ghats treks. */
const TREK = /trek|kumara|kudremukh|bandaje/i;

export type Category = "trek" | "solo" | "experience" | "cruise" | "stay" | "package" | "destination" | "other";

/** The loader for an Experiences search with this `tags` value: every category has its own. */
export function ExperienceSearchLoader({ tag }: { tag: string | null | undefined }) {
  if (tag === "trekking") return <TrekkingLoader fullScreen />;
  if (tag === "solo-travel") return <SoloLoader fullScreen />;
  return <ExperienceLoader fullScreen kind={isExperienceKind(tag) ? tag : "all"} />;
}

/** Whether a title or slug names a trek. */
export const isTrek = (name: string) => {
  try {
    return TREK.test(decodeURIComponent(name));
  } catch {
    return TREK.test(name);
  }
};

/**
 * The full-page loader for a product category, so a page always shows its own category's loader. `name` is the
 * title or slug, used to spot treks among experiences. Categories without their own design use the general loader.
 */
export function CategoryLoader({ category, name = "" }: { category: Category; name?: string }) {
  if (category === "trek" || ((category === "experience" || category === "other") && isTrek(name)))
    return <TrekkingLoader fullScreen />;
  if (category === "solo") return <SoloLoader fullScreen />;
  if (category === "package") return <HolidayLoader fullScreen />;
  return <JourneyLoader kind="general" />;
}
