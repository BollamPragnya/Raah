import { API_URL, readTokens, refreshTokens, tabOf } from "@/lib/server-auth";

/**
 * The signed-in staff member for this tab, or {user:null}. Customers are treated as signed out.
 * A franchise / white-label user comes back as {tenantUser} instead, so the staff console never mistakes them for staff.
 */
export async function GET(req: Request) {
  const tab = tabOf(req);
  const { access, refresh } = await readTokens(tab);
  let token = access ?? (await refreshTokens(tab, refresh));
  if (!token) return Response.json({ user: null });
  let res = await fetch(`${API_URL}/me`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
  if (res.status === 401) {
    token = await refreshTokens(tab, refresh);
    if (!token) return Response.json({ user: null });
    res = await fetch(`${API_URL}/me`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
  }
  const user = res.ok ? ((await res.json()) as { kind?: string }) : null;
  if (user?.kind === "TENANT") return Response.json({ user: null, tenantUser: user });
  return Response.json({ user: user && user.kind === "STAFF" ? user : null, tenantUser: null });
}
