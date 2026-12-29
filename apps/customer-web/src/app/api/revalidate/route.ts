import { timingSafeEqual } from "node:crypto";
import { revalidatePath } from "next/cache";

/**
 * Called by the API when content is published or unpublished so storefront pages refresh
 * immediately instead of waiting for their cache lifetime. Protected by a shared secret.
 */
export async function POST(req: Request) {
  const secret = process.env.REVALIDATE_SECRET;
  const given = req.headers.get("x-revalidate-secret") ?? "";
  const a = Buffer.from(given);
  const b = Buffer.from(secret ?? "");
  if (!secret || a.length !== b.length || !timingSafeEqual(a, b)) return new Response(null, { status: 401 });

  const body = (await req.json().catch(() => null)) as { paths?: unknown } | null;
  const paths = Array.isArray(body?.paths) ? body.paths.filter((p): p is string => typeof p === "string" && p.startsWith("/") && p.length <= 300) : [];
  for (const p of paths.slice(0, 50)) revalidatePath(p);
  return Response.json({ revalidated: paths.length });
}
