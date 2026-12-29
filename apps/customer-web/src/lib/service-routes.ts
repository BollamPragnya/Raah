/**
 * Which storefront service a link or page belongs to. The admin switches services on and off (Settings, Services & access);
 * links to an "off" service are hidden and its pages answer 404. Keys match the API's `site/services`.
 */
export type ServiceMap = Record<string, boolean>;

/** Menu and footer links, by href. */
export const LINK_SERVICE: Record<string, string> = {
  "/trip-match": "holidays",
  "/search?type=package": "holidays",
  "/search?type=experience": "experiences",
  "/events": "events",
  "/destinations": "destinations",
  "/offers": "offers",
};

/** Page sections, by first path segment. Only sections that are a whole service of their own; shared pages (search, home) stay up. */
export const SEGMENT_SERVICE: Record<string, string> = {
  "trip-match": "holidays",
  destinations: "destinations",
  events: "events",
  offers: "offers",
};

/** A missing entry counts as on, so an unreachable API never hides the site. */
export const serviceOn = (services: ServiceMap | undefined, key: string | undefined): boolean => !key || services?.[key] !== false;

export const linkVisible = (services: ServiceMap | undefined, href: string): boolean => serviceOn(services, LINK_SERVICE[href]);

/** Switches off every service a business's plan does not include (null = the plan includes all). */
export function narrowServices(map: ServiceMap, allowed: string[] | null | undefined): ServiceMap {
  if (!allowed) return map;
  const out: ServiceMap = { ...map };
  for (const key of new Set([...Object.values(LINK_SERVICE), ...Object.values(SEGMENT_SERVICE)])) if (key && !allowed.includes(key)) out[key] = false;
  return out;
}
