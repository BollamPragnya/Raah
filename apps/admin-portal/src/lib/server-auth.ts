import "server-only";
import { cookies } from "next/headers";

/**
 * Tokens live in httpOnly cookies and are only ever read on the server (route
 * handlers below). Browser code talks to /api/bff/*, never to the API directly.
 *
 * Every browser tab has its own sign-in: the tab sends an id (x-tab-id, kept in sessionStorage) and the cookies are
 * named after it, so signing in or out in one tab never touches another tab, even for a different account.
 */
// API_INTERNAL_URL (runtime) lets a container reach the API over its private network instead of the public address.
export const API_URL = process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";
const AT = "afs_at_";
const RT = "afs_rt_";
/** Signed-in tabs kept per browser; beyond this the oldest cookies go, so request headers stay small. */
const MAX_TABS = 8;

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

const base = () => ({
  httpOnly: true,
  sameSite: "lax" as const,
  // COOKIE_SECURE=false lets sign-in work over plain HTTP (an IP-only deployment); default stays secure in production.
  secure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === "true" : process.env.NODE_ENV === "production",
  path: "/",
});

/** The calling tab's id, or undefined when the request did not come from a tab of this app. */
export function tabOf(req: Request): string | undefined {
  const id = req.headers.get("x-tab-id");
  return id && /^[A-Za-z0-9_-]{8,64}$/.test(id) ? id : undefined;
}

export async function readTokens(tab: string | undefined) {
  if (!tab) return { access: undefined, refresh: undefined };
  const jar = await cookies();
  return { access: jar.get(AT + tab)?.value, refresh: jar.get(RT + tab)?.value };
}

export async function writeTokens(tab: string, t: TokenPair) {
  const jar = await cookies();
  // Cookies from before per-tab sessions would otherwise sit in every request for 30 days.
  jar.delete("afs_at");
  jar.delete("afs_rt");
  // Session cookies (no expiry) for the refresh token: it is useless once the tab's id is gone, so it should not outlive the browser.
  jar.set(AT + tab, t.accessToken, { ...base(), maxAge: Math.max(60, t.expiresIn - 30) });
  jar.set(RT + tab, t.refreshToken, base());

  const others = jar.getAll().map((c) => c.name).filter((n) => n.startsWith(RT) && n !== RT + tab);
  for (const name of others.slice(0, Math.max(0, others.length - (MAX_TABS - 1)))) {
    jar.delete(name);
    jar.delete(AT + name.slice(RT.length));
  }
}

export async function clearTokens(tab: string | undefined) {
  if (!tab) return;
  const jar = await cookies();
  jar.delete(AT + tab);
  jar.delete(RT + tab);
}

/**
 * One exchange per refresh token: tokens rotate, so a second request in the same tab presenting the same token would
 * look like a replay and the API would revoke the whole session. The answer is kept briefly for requests already in flight.
 */
const exchanges = new Map<string, Promise<TokenPair | undefined>>();

function exchange(refresh: string): Promise<TokenPair | undefined> {
  const known = exchanges.get(refresh);
  if (known) return known;
  const p = fetch(`${API_URL}/auth/refresh`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refreshToken: refresh }),
    cache: "no-store",
  }).then(async (res) => (res.ok ? ((await res.json()) as TokenPair) : undefined));
  exchanges.set(refresh, p);
  p.then(
    () => void setTimeout(() => exchanges.delete(refresh), 10_000).unref?.(),
    () => exchanges.delete(refresh),
  );
  return p;
}

/** Exchanges the tab's refresh token for a new pair (rotating). Returns the new access token, or undefined. */
export async function refreshTokens(tab: string | undefined, refresh: string | undefined): Promise<string | undefined> {
  if (!tab || !refresh) return undefined;
  const pair = await exchange(refresh);
  if (!pair) {
    await clearTokens(tab);
    return undefined;
  }
  await writeTokens(tab, pair);
  return pair.accessToken;
}
