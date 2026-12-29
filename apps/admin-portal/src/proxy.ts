import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { splitWorkspace } from "@/lib/workspaces";

/**
 * Optimistic gate: no session cookie, no portal. The API still authorises every call by role.
 * Role workspaces live under /<slug>/...; the prefix is rewritten away so the pages themselves stay flat.
 */
export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  // Page loads carry no tab id, so this only checks that some tab has signed in; the shell checks this tab's own session.
  const inBusiness = pathname === "/business" || pathname.startsWith("/business/");
  if (!req.cookies.getAll().some((c) => /^afs_(at|rt)_/.test(c.name))) {
    const url = new URL(inBusiness ? "/business-login" : "/login", req.url);
    if (pathname !== "/") url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }

  // Franchise / white-label area: its own pages, no staff workspace prefix. The API authorises every call by membership.
  if (inBusiness) return NextResponse.next();

  const { workspace, rest } = splitWorkspace(pathname);
  if (workspace) {
    const target = req.nextUrl.clone();
    target.pathname = rest;
    return NextResponse.rewrite(target);
  }

  // Unprefixed link: the shell sends it to this tab's own signed-in user's workspace. No browser-wide cookie is used here,
  // because tabs sign in separately and a shared "last workspace" would drag one tab into another tab's workspace.
  return NextResponse.next();
}

export const config = {
  // Everything except the public pages (sign-in, accept-invite), the auth/BFF routes and static assets.
  matcher: ["/((?!login|business-login|accept-invite|api/auth|api/bff|_next/static|_next/image|images/|favicon.ico).*)"],
};
