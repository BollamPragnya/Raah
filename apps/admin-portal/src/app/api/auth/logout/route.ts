import { API_URL, clearTokens, readTokens, tabOf } from "@/lib/server-auth";

/** Signs out the calling tab only; other tabs keep their own sessions. */
export async function POST(req: Request) {
  const tab = tabOf(req);
  const { refresh } = await readTokens(tab);
  if (refresh) {
    await fetch(`${API_URL}/auth/logout`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken: refresh }),
      cache: "no-store",
    }).catch(() => undefined);
  }
  await clearTokens(tab);
  return new Response(null, { status: 204 });
}
