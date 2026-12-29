"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useSession } from "@/hooks/use-session";

export interface StaffMember {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  roles: string[];
  status: string;
  totpEnabled: boolean;
  ipAllowlist?: string[];
  lockedUntil?: string | null;
  failedAttempts?: number;
  createdAt: string;
}

/** The staff directory (admins and ops managers only), with a helper to turn an id into a name. */
export function useStaff() {
  const { can } = useSession();
  const q = useQuery({ queryKey: ["staff"], enabled: can("ADMIN", "OPS_MANAGER"), queryFn: () => api<StaffMember[]>("admin/staff"), staleTime: 60_000 });
  const byId = new Map((q.data ?? []).map((s) => [s.id, s]));
  return { ...q, list: q.data ?? [], nameOf: (id: string | null | undefined) => (id ? (byId.get(id)?.name ?? byId.get(id)?.email ?? `${id.slice(0, 8)}...`) : "Unassigned") };
}
