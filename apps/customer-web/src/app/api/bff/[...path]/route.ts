import type { NextRequest } from "next/server";
import { API_URL, readTokens, refreshTokens } from "@/lib/server-auth";
import { requestHost, tenantMode } from "@/lib/tenant-site";

/**
 * Same-origin proxy to the API for browser code. Adds the bearer token from the
 * httpOnly cookie, refreshes it once on 401, and forwards the headers the API
 * cares about (idempotency, device id).
 */
// Geo and language headers let the API pick a currency for guests; the CDN sets them on the browser request, not on ours.
const FORWARD = [
  "content-type",
  "idempotency-key",
  "x-device-id",
  "x-correlation-id",
  "accept-language",
  "cf-ipcountry",
  "cloudfront-viewer-country",
  "x-vercel-ip-country",
  "x-appengine-country",
  "x-country-code",
];

async function handle(req: NextRequest, ctx: RouteContext<"/api/bff/[...path]">) {
  const { path } = await ctx.params;
  const url = `${API_URL}/${path.join("/")}${req.nextUrl.search}`;
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer();

  // On a white-label site the API must know which business the visitor is talking to. The host comes from the
  // request this server received, never from the browser's own headers, and travels with a shared secret.
  const siteHost = tenantMode() ? await requestHost() : undefined;
  const send = (token?: string) => {
    const headers = new Headers();
    if (siteHost) {
      headers.set("x-site-host", siteHost);
      if (process.env.TENANT_SITE_SECRET) headers.set("x-site-secret", process.env.TENANT_SITE_SECRET);
    }
    for (const h of FORWARD) {
      const v = req.headers.get(h);
      if (v) headers.set(h, v);
    }
    headers.set("x-forwarded-for", req.headers.get("x-forwarded-for") ?? "");
    if (token) headers.set("authorization", `Bearer ${token}`);
    return fetch(url, { method: req.method, headers, body, cache: "no-store" }).catch(() => null);
  };

  const { access, refresh } = await readTokens();
  let token = access ?? (refresh ? await refreshTokens(refresh).catch(() => undefined) : undefined);
  let res = await send(token);
  if (res?.status === 401 && refresh) {
    token = await refreshTokens(refresh).catch(() => undefined);
    if (token) res = await send(token);
  }
  if (!res) {
    return Response.json(
      { title: "Service unavailable", status: 503, code: "API_UNAVAILABLE", detail: "The service is temporarily unavailable. Please try again shortly." },
      { status: 503, headers: { "cache-control": "no-store", "retry-after": "5" } },
    );
  }
  const out = new Headers();
  for (const h of ["content-type", "idempotent-replayed", "content-disposition", "x-correlation-id"]) {
    const v = res.headers.get(h);
    if (v) out.set(h, v);
  }
  return new Response(res.status === 204 ? null : res.body, { status: res.status, headers: out });
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
