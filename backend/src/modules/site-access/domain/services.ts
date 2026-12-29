/** Every service the business can offer. Order is the order shown in the admin portal. */
export const SERVICES = [
  { key: 'holidays', label: 'Holidays' },
  { key: 'experiences', label: 'Experiences' },
  { key: 'events', label: 'Events' },
  { key: 'destinations', label: 'Destinations' },
  { key: 'offers', label: 'Offers' },
] as const;

export type ServiceKey = (typeof SERVICES)[number]['key'];
/** A service with no saved row is on, unless it is declared defaultOn: false. */
export const serviceDefault = (key: string): boolean => (SERVICES.find((s) => s.key === key) as { defaultOn?: boolean } | undefined)?.defaultOn ?? true;
export const SERVICE_KEYS: readonly string[] = SERVICES.map((s) => s.key);

/** Staff roles whose sidebar can be configured (SUPER_ADMIN always sees everything). */
export const CONFIGURABLE_ROLES = ['ADMIN', 'OPS_MANAGER', 'CONSULTANT', 'SUPPORT_AGENT', 'FINANCE', 'CONTENT_EDITOR'] as const;
