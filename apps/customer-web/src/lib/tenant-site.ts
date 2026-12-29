import "server-only";
import { headers } from "next/headers";
import { API_URL } from "./server-auth";
import type { Brand } from "./brand";

/**
 * Tenant mode is a separate deployment of this same app (TENANT_SITE_MODE=on). Only that one reads the request's host,
 * which makes its pages dynamic; Raah's own site never calls headers() here and stays fully static/cached.
 */
export const tenantMode = (): boolean => process.env.TENANT_SITE_MODE === "on";

/** The request's hostname as the browser sent it (Caddy passes Host through). */
export async function requestHost(): Promise<string | undefined> {
  const h = await headers();
  return (h.get("x-forwarded-host") ?? h.get("host") ?? undefined)?.split(",")[0]?.trim().toLowerCase();
}

/** Branding for the site being viewed, or null (not tenant mode, or a host that is not an active white-label site). */
export async function getTenantSite(): Promise<Brand | null> {
  if (!tenantMode()) return null;
  const host = await requestHost();
  if (!host) return null;
  try {
    const res = await fetch(`${API_URL}/public/site-config?host=${encodeURIComponent(host)}`, { next: { revalidate: 60 } });
    return res.ok ? ((await res.json()) as Brand) : null;
  } catch {
    return null;
  }
}
