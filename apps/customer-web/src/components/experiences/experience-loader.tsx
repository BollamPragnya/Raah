import { BrandLoader } from "@/components/common/brand-loader";

export type ExperienceKind = "all" | "adventure" | "wildlife" | "water-sports" | "cultural";

const KINDS: Record<ExperienceKind, { title: string; subtitle: string }> = {
  all: { title: "Finding experiences…", subtitle: "Discovering the best activities for you" },
  adventure: { title: "Finding adventure experiences…", subtitle: "Discovering thrilling activities for you" },
  wildlife: { title: "Finding wildlife experiences…", subtitle: "Discovering nature and wildlife adventures for you" },
  "water-sports": { title: "Finding water sports experiences…", subtitle: "Discovering exciting water activities for you" },
  cultural: { title: "Finding cultural experiences…", subtitle: "Discovering heritage, art and local experiences for you" },
};

export const isExperienceKind = (v: string | null | undefined): v is ExperienceKind => !!v && v in KINDS;

/**
 * Loading screen for one Experiences category (Trekking and Solo travel have their own messages). `fullScreen` covers
 * the whole site like the other loaders.
 */
export function ExperienceLoader({ kind, fullScreen = false, className }: { kind: ExperienceKind; fullScreen?: boolean; className?: string }) {
  const k = KINDS[kind];
  return <BrandLoader title={k.title} subtitle={k.subtitle} fullScreen={fullScreen} className={className} />;
}
