import { API_URL, TokenPair, writeTokens } from "@/lib/server-auth";

/** Guest sign-in: creates a lightweight account, then keeps the tokens in httpOnly cookies. */
export async function POST(req: Request) {
  const res = await fetch(`${API_URL}/auth/guest`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": req.headers.get("x-forwarded-for") ?? "" },
    body: await req.text(),
    cache: "no-store",
  });
  if (!res.ok) return new Response(await res.text(), { status: res.status, headers: { "content-type": "application/problem+json" } });
  await writeTokens((await res.json()) as TokenPair);
  return Response.json({ ok: true });
}
