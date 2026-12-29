import { API_URL, TokenPair, writeTokens } from "@/lib/server-auth";

const PROVIDERS = new Set(["google", "apple"]);

/** Exchanges a Google / Apple ID token (plus its nonce) for a session; tokens stay in httpOnly cookies (K21). */
export async function POST(req: Request, ctx: RouteContext<"/api/auth/social/[provider]">) {
  const { provider } = await ctx.params;
  if (!PROVIDERS.has(provider)) return Response.json({ title: "Unknown sign-in provider", status: 404 }, { status: 404 });
  const res = await fetch(`${API_URL}/auth/social/${provider}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": req.headers.get("x-forwarded-for") ?? "" },
    body: await req.text(),
    cache: "no-store",
  });
  if (!res.ok) return new Response(await res.text(), { status: res.status, headers: { "content-type": "application/problem+json" } });
  await writeTokens((await res.json()) as TokenPair);
  return Response.json({ ok: true });
}
