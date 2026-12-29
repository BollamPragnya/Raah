import { API_URL, TokenPair, writeTokens } from "@/lib/server-auth";

/** Verifies the OTP, then keeps the tokens in httpOnly cookies. The browser only learns "signed in". */
export async function POST(req: Request) {
  const res = await fetch(`${API_URL}/auth/otp/verify`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": req.headers.get("x-forwarded-for") ?? "" },
    body: await req.text(),
    cache: "no-store",
  });
  if (!res.ok) return new Response(await res.text(), { status: res.status, headers: { "content-type": "application/problem+json" } });
  await writeTokens((await res.json()) as TokenPair);
  return Response.json({ ok: true });
}
