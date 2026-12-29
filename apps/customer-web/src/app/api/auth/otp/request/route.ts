import { API_URL } from "@/lib/server-auth";

/** Passes the phone number through; the API enforces OTP rate limits. */
export async function POST(req: Request) {
  const res = await fetch(`${API_URL}/auth/otp/request`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": req.headers.get("x-forwarded-for") ?? "" },
    body: await req.text(),
    cache: "no-store",
  });
  return new Response(await res.text(), { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } });
}
