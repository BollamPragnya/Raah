"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Me } from "@/types/api";

export function useSession() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["session"],
    queryFn: async () => ((await (await fetch("/api/auth/session", { cache: "no-store" })).json()) as { user: Me | null }).user,
    staleTime: 60_000,
  });
  return {
    user: q.data ?? null,
    loading: q.isLoading,
    refresh: () => qc.invalidateQueries({ queryKey: ["session"] }),
    async logout() {
      await fetch("/api/auth/logout", { method: "POST" });
      qc.clear();
      // Full navigation on purpose: drops every cached query and server-rendered state.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/");
    },
  };
}
