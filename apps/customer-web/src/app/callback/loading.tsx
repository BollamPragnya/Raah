import { TrekAwareLoading } from "@/components/experiences/trek-aware-loading";

/** Shown while this page streams in; a callback request for a trek gets the trekking loader. */
export default function Loading() {
  return <TrekAwareLoading from="callback" />;
}
