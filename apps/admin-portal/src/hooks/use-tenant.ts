"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { activeTenantId, Membership, setActiveTenantId, subscribeTenant, TenantMe } from "@/lib/tenant";
import { tabFetch } from "@/lib/tab-fetch";

export interface TenantUser {
  id: string;
  name: string | null;
  email: string | null;
  avatarUrl?: string | null;
}

/** Sign-in state of a franchise / white-label user in this tab, their businesses, and the one they are acting for. */
export function useTenantSession() {
  const qc = useQueryClient();
  const chosen = useSyncExternalStore(subscribeTenant, activeTenantId, () => undefined);

  const session = useQuery({
    queryKey: ["tenant-session"],
    queryFn: async () => ((await (await tabFetch("/api/auth/session", { cache: "no-store" })).json()) as { tenantUser?: TenantUser | null }).tenantUser ?? null,
    staleTime: 60_000,
  });
  const memberships = useQuery({
    queryKey: ["tenant-memberships"], enabled: Boolean(session.data), queryFn: () => api<Membership[]>("tenant/memberships"),
    // A business waiting to go live switches on by itself once its bills are paid: keep checking until it does.
    refetchInterval: (q) => ((q.state.data ?? []).some((m) => m.usable) || !(q.state.data ?? []).some((m) => m.status === "PENDING") ? false : 5000),
  });

  const list = memberships.data ?? [];
  const usable = list.filter((m) => m.usable);
  // The remembered choice only counts while it is still one of the user's usable businesses.
  // With no live business, a pending one is still opened, but only for its bills (see TenantShell).
  const activeId = usable.find((m) => m.id === chosen)?.id ?? usable[0]?.id ?? list.find((m) => m.status === "PENDING")?.id;
  const active = list.find((m) => m.id === activeId);

  // The header must be in place before the first tenant-scoped call.
  if (activeId && activeId !== chosen) setActiveTenantId(activeId);

  const me = useQuery({ queryKey: ["tenant-me", activeId], enabled: Boolean(activeId), queryFn: () => api<TenantMe>("tenant/me") });

  return {
    user: session.data ?? null,
    loading: session.isLoading || (Boolean(session.data) && memberships.isLoading),
    memberships: list,
    active,
    /** The business is not live yet: only its bills are open. */
    locked: active?.status === "PENDING",
    me: me.data,
    can: (...needed: string[]) => needed.every((p) => me.data?.permissions.includes(p)),
    switchTo(id: string) {
      setActiveTenantId(id);
      qc.removeQueries({ predicate: (q) => !["tenant-session", "tenant-memberships"].includes(String(q.queryKey[0])) });
    },
    async logout() {
      await tabFetch("/api/auth/logout", { method: "POST" });
      setActiveTenantId(undefined);
      qc.clear();
      window.location.assign("/business-login");
    },
  };
}
