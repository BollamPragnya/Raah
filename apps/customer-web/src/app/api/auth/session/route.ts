import { API_URL, readTokens, refreshTokens } from "@/lib/server-auth";

/**
 * Who is signed in? 200 with the profile, or 200 {user:null}. Never an error for "signed out".
 * If the API cannot be reached the answer is unknown: a retryable 503, with the cookies left alone.
 */
export async function GET() {
  try {
    let { access } = await readTokens();
    const { refresh } = await readTokens();
    if (!access) access = await refreshTokens(refresh);
    if (!access) return Response.json({ user: null });
    let res = await fetch(`${API_URL}/me`, { headers: { authorization: `Bearer ${access}` }, cache: "no-store" });
    if (res.status === 401) {
      access = await refreshTokens(refresh);
      if (!access) return Response.json({ user: null });
      res = await fetch(`${API_URL}/me`, { headers: { authorization: `Bearer ${access}` }, cache: "no-store" });
    }
    return Response.json({ user: res.ok ? await res.json() : null });
  } catch {
    return Response.json({ user: null }, { status: 503, headers: { "cache-control": "no-store", "retry-after": "5" } });
  }
}
