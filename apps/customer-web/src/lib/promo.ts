/** Rules for the home page promo popup that do not need a browser to be understood (and are tested without one). */

/** How long the page is quiet before the popup appears. */
export const PROMO_DELAY_MS = 2500;
/** How long each slide stays before the carousel moves on by itself. */
export const PROMO_ADVANCE_MS = 5000;
/** How far a finger or pointer must travel sideways to count as a swipe. */
const SWIPE_PX = 50;

// Kept in memory, not in storage: a full page load or refresh starts afresh and shows the popup again, while moving
// around the site and back to the home page does not bring it back.
let shown = false;

export const promoSeen = (): boolean => shown;

export function markPromoSeen(): void {
  shown = true;
}

/** The slide `delta` places from `index`, wrapping round at both ends. */
export const stepIndex = (index: number, delta: number, count: number): number => (count <= 0 ? 0 : (((index + delta) % count) + count) % count);

/** -1 (go back) or 1 (go forward) for a sideways drag; 0 when it was too short to mean anything. */
export const swipeStep = (dx: number): -1 | 0 | 1 => (dx <= -SWIPE_PX ? 1 : dx >= SWIPE_PX ? -1 : 0);

/** A link on this site (opened in place) as opposed to an outside address. */
export const isSitePath = (url: string): boolean => url.startsWith("/") && !url.startsWith("//");

/** Tells the API a slide was shown or clicked. A beacon survives the page being left, which a plain request may not. */
export function reportPromo(id: string, type: "view" | "click"): void {
  try {
    const url = `/api/bff/promos/${encodeURIComponent(id)}/event`;
    const body = JSON.stringify({ type });
    if (navigator.sendBeacon?.(url, new Blob([body], { type: "application/json" }))) return;
    void fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => undefined);
  } catch {
    // Counting must never get in the way of the page.
  }
}
