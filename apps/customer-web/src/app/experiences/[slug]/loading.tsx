import { TrekAwareLoading } from "@/components/experiences/trek-aware-loading";

/**
 * Shown while this page streams in. It sits below the layout's existence check, so a missing item still gets a 404.
 * Trek pages get the trekking loader; other experiences keep the general one.
 */
export default function Loading() {
  return <TrekAwareLoading from="experience" />;
}
