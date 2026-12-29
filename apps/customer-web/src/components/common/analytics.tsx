"use client";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/kit";
import { api } from "@/lib/api";
import { useSession } from "@/hooks/use-session";
import { setConsent, track, useConsent } from "@/lib/analytics";

/** Page views, once consent is given. */
export function PageViews() {
  const path = usePathname();
  useEffect(() => {
    track("page_view", { path, referrer: document.referrer.slice(0, 200), title: document.title.slice(0, 120) });
  }, [path]);
  return null;
}

/** Fires one analytics event when a page or panel appears (e.g. view_item). */
export function TrackEvent({ name, props }: { name: string; props?: Record<string, string | number | boolean> }) {
  const key = JSON.stringify(props ?? {});
  useEffect(() => {
    track(name, props);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the stable form of `props`
  }, [name, key]);
  return null;
}

/** Asks once. "Essential only" is as easy as "Accept all", and the choice is synced to the account when signed in. */
export function ConsentBanner() {
  const consent = useConsent();
  const { user } = useSession();
  const [customise, setCustomise] = useState(false);
  const [choice, setChoice] = useState({ analytics: false, ads: false });

  if (consent.decided) return null;

  const save = (c: { analytics: boolean; ads: boolean }) => {
    setConsent(c);
    // Signed-in visitors also record it on their account.
    if (user) api("me/consent", { method: "PUT", body: c }).catch(() => undefined);
  };

  return (
    <div role="dialog" aria-label="Cookie and tracking preferences" className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-5xl rounded-2xl border border-border bg-surface p-5 shadow-lift">
      <div className="flex flex-col gap-4 text-sm leading-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <p>
            We use cookies that the site needs to work. With your permission we also measure how it is used and, if you allow, tell advertisers which ads led to a booking.
          </p>
          {customise && (
            <div className="space-y-1">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked disabled /> Essential (always on)
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={choice.analytics} onChange={(e) => setChoice((c) => ({ ...c, analytics: e.target.checked }))} /> Usage measurement
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={choice.ads} onChange={(e) => setChoice((c) => ({ ...c, ads: e.target.checked }))} /> Advertising measurement
              </label>
            </div>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {customise ? (
            <Button onClick={() => save(choice)}>Save choices</Button>
          ) : (
            <Button variant="secondary" onClick={() => setCustomise(true)}>
              Choose
            </Button>
          )}
          <Button variant="secondary" onClick={() => save({ analytics: false, ads: false })}>
            Essential only
          </Button>
          <Button onClick={() => save({ analytics: true, ads: true })}>Accept all</Button>
        </div>
      </div>
    </div>
  );
}
