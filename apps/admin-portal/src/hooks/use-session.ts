"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { tabFetch } from "@/lib/tab-fetch";

export interface Staff {
  id: string;
  name: string | null;
  email: string | null;
  roles: string[];
  avatarUrl?: string | null;
}

export function useSession() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["session"],
    queryFn: async () => ((await (await tabFetch("/api/auth/session",{ cache: "no-store" })).json()) as { user: Staff | null }).user,
    staleTime: 60_000,
  });
  const roles = q.data?.roles ?? [];
  return {
    user: q.data ?? null,
    loading: q.isLoading,
    /** SUPER_ADMIN passes every role check, as in the API. */
    can: (...allowed: string[]) => roles.includes("SUPER_ADMIN") || allowed.some((r) => roles.includes(r)),
    async logout() {
      // Signs out this tab only.
      await tabFetch("/api/auth/logout", { method: "POST" });
      qc.clear();
      // Full navigation on purpose: drops every cached query.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/login");
    },
  };
}
