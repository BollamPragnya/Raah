import { JourneyLoader } from "@/components/ui/journey-loader";

/** Shown while this page streams in. */
export default function Loading() {
  return <JourneyLoader kind="general" />;
}
