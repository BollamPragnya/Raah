import { JourneyLoader } from "@/components/ui/journey-loader";

/** Shown while this page streams in. It sits below the layout's existence check, so a missing item still gets a 404. */
export default function Loading() {
  return <JourneyLoader kind="general" />;
}
