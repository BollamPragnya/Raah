import type { ReactNode } from "react";

export function ItineraryDays({ children }: { children: ReactNode }) {
  return (
    <section id="itinerary" className="hd-section">
      <h2>Day by day</h2>
      <ol className="reader-days">{children}</ol>
    </section>
  );
}
