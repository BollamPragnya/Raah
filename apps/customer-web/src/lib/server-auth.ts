import "server-only";
import { cookies } from "next/headers";

/**
 * Tokens live in httpOnly cookies and are only ever read on the server (route
 * handlers below). Browser code talks to /api/bff/*, never to the API directly.
 */
// API_INTERNAL_URL (runtime) lets a container reach the API over its private network instead of the public address.
export const API_URL = process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";
const AT = "af_at";
const RT = "af_rt";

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

export async function readTokens() {
  const jar = await cookies();
  return { access: jar.get(AT)?.value, refresh: jar.get(RT)?.value };
}

export async function writeTokens(t: TokenPair) {
  const jar = await cookies();
  jar.set(AT, t.accessToken, { ...base(), maxAge: Math.max(60, t.expiresIn - 30) });
  jar.set(RT, t.refreshToken, { ...base(), maxAge: 60 * 60 * 24 * 30 });
}

export async function clearTokens() {
  const jar = await cookies();
  jar.delete(AT);
  jar.delete(RT);
}

/** Exchanges the refresh token for a new pair (rotating). Returns the new access token, or undefined. */
export async function refreshTokens(refresh: string | undefined): Promise<string | undefined> {
  if (!refresh) return undefined;
  const res = await fetch(`${API_URL}/auth/refresh`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refreshToken: refresh }),
    cache: "no-store",
  });
  if (!res.ok) {
    await clearTokens();
    return undefined;
  }
  const pair = (await res.json()) as TokenPair;
  await writeTokens(pair);
  return pair.accessToken;
}
