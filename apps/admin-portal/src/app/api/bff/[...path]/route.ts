import type { NextRequest } from "next/server";
import { API_URL, readTokens, refreshTokens, tabOf } from "@/lib/server-auth";

/**
 * Same-origin proxy to the API for browser code. Adds the bearer token from the
 * httpOnly cookie, refreshes it once on 401, and forwards the headers the API
 * cares about (idempotency, device id).
 */
// x-tenant-id is only a request: the API checks the signed-in user's membership before honouring it.
const FORWARD = ["content-type", "idempotency-key", "x-device-id", "x-correlation-id", "x-tenant-id"];

async function handle(req: NextRequest, ctx: RouteContext<"/api/bff/[...path]">) {
  const { path } = await ctx.params;
  const url = `${API_URL}/${path.join("/")}${req.nextUrl.search}`;
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer();

  const send = (token?: string) => {
    const headers = new Headers();
    for (const h of FORWARD) {
      const v = req.headers.get(h);
      if (v) headers.set(h, v);
    }
    headers.set("x-forwarded-for", req.headers.get("x-forwarded-for") ?? "");
    if (token) headers.set("authorization", `Bearer ${token}`);
    return fetch(url, { method: req.method, headers, body, cache: "no-store" });
  };

  const tab = tabOf(req);
  const { access, refresh } = await readTokens(tab);
  let token = access ?? (refresh ? await refreshTokens(tab, refresh) : undefined);
  let res = await send(token);
  if (res.status === 401 && refresh) {
    token = await refreshTokens(tab, refresh);
    if (token) res = await send(token);
  }
  const out = new Headers();
  for (const h of ["content-type", "idempotent-replayed", "content-disposition", "x-correlation-id"]) {
    const v = res.headers.get(h);
    if (v) out.set(h, v);
  }
  return new Response(res.status === 204 ? null : res.body, { status: res.status, headers: out });
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
