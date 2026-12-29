/**
 * Counting for the admin-written offer cards. Same shape as the promo slide counters: a beacon where the browser
 * has one, because a click navigates away and a plain request can be cancelled mid-flight.
 */
function beacon(path: string, body: unknown): void {
  try {
    const url = `/api/bff/${path}`;
    const payload = JSON.stringify(body);
    if (navigator.sendBeacon?.(url, new Blob([payload], { type: "application/json" }))) return;
    void fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: payload, keepalive: true }).catch(() => undefined);
  } catch {
    // Counting must never get in the way of the page.
  }
}

/** The cards actually put on screen, sent once per render rather than one request each. */
export const reportOffersSeen = (ids: string[]): void => {
  if (ids.length) beacon("offers/cards/seen", { ids });
};

export const reportOfferClick = (id: string): void => beacon(`offers/cards/${encodeURIComponent(id)}/click`, {});
