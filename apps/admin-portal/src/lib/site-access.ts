"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

/** Sidebar tabs that belong to a service. When that service is switched off the tab disappears for everyone. */
export const TAB_SERVICE: Record<string, string> = {
  "/catalogue/packages": "holidays",
  "/offers": "offers",
  "/catalogue/experiences": "experiences",
  "/catalogue/destinations": "destinations",
};

/** Tabs every signed-in person keeps, so nobody can lock themselves (or the admins) out. */
export const ALWAYS_VISIBLE = new Set(["/profile", "/security", "/site-access"]);

export interface TabOverride {
  role: string;
  tab: string;
  enabled: boolean;
}

/** Service switches and this person's tab overrides, as the sidebar needs them. Until they load nothing is hidden. */
export function useSiteAccess() {
  const services = useQuery({ queryKey: ["site-services"], queryFn: () => api<{ services: Record<string, boolean> }>("site/services"), staleTime: 60_000 });
  const mine = useQuery({ queryKey: ["my-tab-access"], queryFn: () => api<{ overrides: TabOverride[] }>("me/access/tabs"), staleTime: 60_000 });
  const serviceOn = (key: string) => services.data?.services[key] ?? true;
  const overrides = mine.data?.overrides ?? [];

  /** Whether a role has the tab: an override wins, otherwise the portal's built-in default for that role. */
  const roleHas = (item: { href: string; roles: string[] }, role: string) => overrides.find((o) => o.role === role && o.tab === item.href)?.enabled ?? item.roles.includes(role);

  /**
   * Whether the menu shows this tab. `base` is the built-in answer (the role list in the menu definition).
   * The service must be on; then any role in play that has the tab (by default or by an admin's grant) shows it.
   */
  const allowed = (item: { href: string; roles: string[] }, roles: string[], superAdmin: boolean, base: boolean): boolean => {
    const service = TAB_SERVICE[item.href];
    if (service && !serviceOn(service)) return false;
    if (superAdmin || ALWAYS_VISIBLE.has(item.href)) return base;
    return roles.some((r) => roleHas(item, r));
  };
  return { serviceOn, allowed };
}
