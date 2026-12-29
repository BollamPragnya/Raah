/**
 * The API paths (after /api/v1/) behind each admin portal tab. When an admin grants a tab to a role that does not
 * have it by default, that role may call these paths even where @Roles would otherwise refuse it.
 * Keys are the portal's sidebar hrefs.
 */
const CONTENT = ['admin/content', 'admin/media', 'admin/cms'];

export const TAB_ROUTES: Record<string, string[]> = {
  '/dashboard': ['admin/reports/dashboard', 'admin/bookings', 'ops/leads'],
  '/inbox': ['ops/inbox'],
  '/bookings': ['admin/bookings', 'ops/bookings', 'admin/payments/refunds', 'admin/partner-requests'],
  '/leads': ['ops/leads', 'ops/quotes'],
  '/ops-tasks': ['ops/tasks'],
  '/support': ['ops/support', 'support/tickets'],
  '/reviews': ['admin/reviews'],
  '/fraud': ['admin/fraud'],
  '/suppliers': ['admin/suppliers', 'admin/ops'],
  '/payments': ['admin/payments'],
  '/pricing': ['admin/pricing', 'admin/tax'],
  '/finance-settings': ['admin/currency', 'admin/tax'],
  '/reports': ['admin/reports'],
  '/catalogue/packages': [...CONTENT, 'admin/packages', 'admin/inventory'],
  '/package-offers': ['admin/offers'],
  '/catalogue/experiences': CONTENT,
  '/catalogue/cruises': [...CONTENT, 'admin/cruises'],
  '/catalogue/stays': [...CONTENT, 'admin/stays'],
  '/catalogue/destinations': CONTENT,
  '/catalogue/blogs': CONTENT,
  '/catalogue/pages': CONTENT,
  '/templates': ['admin/notifications'],
  '/staff': ['admin/staff'],
  '/consultants': ['ops/consultants', 'ops/crm'],
  '/audit': ['admin/audit'],
};

/** Every tab an admin can configure, including those with no extra API paths. */
export const KNOWN_TABS: readonly string[] = Object.keys(TAB_ROUTES);

/** Tabs whose paths include `path` (e.g. "admin/staff/123"). */
export function tabsForPath(path: string): string[] {
  return KNOWN_TABS.filter((tab) => TAB_ROUTES[tab]!.some((p) => path === p || path.startsWith(`${p}/`)));
}
