import { API_URL, TokenPair, tabOf, writeTokens } from "@/lib/server-auth";

/** Franchise / white-label sign-in for the calling tab. Same contract as the staff route; AUTH_2FA_REQUIRED passes through. */
export async function POST(req: Request) {
  const tab = tabOf(req);
  if (!tab) return Response.json({ title: "Missing tab id", status: 400 }, { status: 400, headers: { "content-type": "application/problem+json" } });
  const res = await fetch(`${API_URL}/auth/tenant/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": req.headers.get("x-forwarded-for") ?? "" },
    body: await req.text(),
    cache: "no-store",
  });
  if (!res.ok) return new Response(await res.text(), { status: res.status, headers: { "content-type": "application/problem+json" } });
  await writeTokens(tab, (await res.json()) as TokenPair);
  return Response.json({ ok: true });
}
