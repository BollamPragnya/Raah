import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SEGMENT_SERVICE, narrowServices, serviceOn, type ServiceMap } from "@/lib/service-routes";

const API_URL = process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";
let switches: { at: number; insurance: boolean } | undefined;

/** INSURANCE_ENABLED and the Club membership service switch, from the API (cached one minute, the same promise the admin page makes); off when the API cannot say. */
async function featureSwitches(): Promise<{ insurance: boolean }> {
  if (switches && Date.now() - switches.at < 60_000) return switches;
  try {
    const res = await fetch(`${API_URL}/config/commerce`);
    if (!res.ok) throw new Error(`config/commerce answered ${res.status}`);
    const body = await res.json();
    switches = { at: Date.now(), insurance: body.insuranceEnabled === true };
  } catch {
    // Off while the API cannot say, but ask again soon: a short outage must not hide these pages for a minute.
    switches = { at: Date.now() - 60_000 + 15_000, insurance: false };
  }
  return switches;
}

const siteServices = new Map<string, { at: number; services: string[] | null }>();

/** On a white-label site: the services its plan includes (cached a minute); null = all, or not tenant mode. */
async function planServices(host: string): Promise<string[] | null> {
  if (process.env.TENANT_SITE_MODE !== "on") return null;
  const hit = siteServices.get(host);
  if (hit && Date.now() - hit.at < 60_000) return hit.services;
  let services: string[] | null = null;
  try {
    const res = await fetch(`${API_URL}/public/site-config?host=${encodeURIComponent(host)}`);
    if (res.ok) services = (await res.json()).services ?? null;
  } catch {
    /* the API cannot say: leave everything on, as for the admin switches */
  }
  siteServices.set(host, { at: Date.now(), services });
  return services;
}

let offered: { at: number; services: ServiceMap } | undefined;

/** Which services the admin has switched on (cached a minute); everything counts as on when the API cannot say. */
async function services(): Promise<ServiceMap> {
  if (offered && Date.now() - offered.at < 60_000) return offered.services;
  try {
    const res = await fetch(`${API_URL}/site/services`);
    offered = { at: Date.now(), services: res.ok ? ((await res.json()).services ?? {}) : {} };
  } catch {
    offered = { at: Date.now(), services: {} };
  }
  return offered.services;
}

/**
 * Optimistic gate only: sends visitors without a session cookie to the login
 * page. The API still authorises every request; this just saves a round trip.
 * Also answers /insurance with a real 404 while they are off (decided here, before any page streams).
 */
export async function proxy(req: NextRequest) {
  if (req.nextUrl.pathname === "/insurance" || req.nextUrl.pathname.startsWith("/insurance/")) {
    if ((await featureSwitches()).insurance) return NextResponse.next();
    return NextResponse.rewrite(new URL("/not-offered", req.url), { status: 404 });
  }
  // A service the admin has switched off answers 404, whoever asks and whether or not they are signed in.
  const segment = req.nextUrl.pathname.split("/")[1] ?? "";
  if (SEGMENT_SERVICE[segment] && !serviceOn(narrowServices(await services(), await planServices((req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(",")[0]!.trim().toLowerCase())), SEGMENT_SERVICE[segment])) {
    return NextResponse.rewrite(new URL("/not-offered", req.url), { status: 404 });
  }
  if (!PROTECTED.some((p) => req.nextUrl.pathname === p || req.nextUrl.pathname.startsWith(`${p}/`))) return NextResponse.next();
  if (req.cookies.has("af_at") || req.cookies.has("af_rt")) return NextResponse.next();
  const url = new URL("/login", req.url);
  url.searchParams.set("next", req.nextUrl.pathname + req.nextUrl.search);
  return NextResponse.redirect(url);
}

/** Pages that need a signed-in visitor. The matcher also lists the service pages above, which are public. */
const PROTECTED = ["/account", "/bookings", "/checkout", "/payment", "/cart", "/support", "/wallet", "/rewards", "/split"];

export const config = {
  matcher: ["/account/:path*", "/bookings/:path*", "/checkout/:path*", "/payment/:path*", "/cart/:path*", "/support/:path*", "/wallet/:path*", "/rewards/:path*", "/split/:path*", "/insurance", "/insurance/:path*"],
};
