import type { ReactNode } from "react";
import "@/components/common/service-dashboard.css";

/** The hero and overlapping content card used by the bus, cab and visa pages, for pages that only list content (offers, blog). */
export function ServiceHero({ theme, eyebrow, title, accent, subtitle, children }: { theme: string; eyebrow: string; title: string; accent?: string; subtitle: string; children: ReactNode }) {
  return (
    <div className={`service-dashboard sv-${theme}`}>
      <section className="sv-hero">
        <div className="sv-shell">
          <p className="sv-eyebrow">{eyebrow}</p>
          <h1>
            {title} {accent && <span>{accent}</span>}
          </h1>
          <p className="sv-subtitle">{subtitle}</p>
        </div>
      </section>
      <div className="sv-shell sv-content">
        <div className="sv-search-card space-y-8">{children}</div>
      </div>
    </div>
  );
}
