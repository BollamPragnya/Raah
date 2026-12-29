"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { Skeleton } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { splitWorkspace, workspacesFor } from "@/lib/workspaces";

/** Lands each person in their own workspace (the dashboard is for management and finance only). */
export default function Index() {
  const router = useRouter();
  const path = usePathname();
  const { user, loading } = useSession();
  useEffect(() => {
    if (loading) return;
    if (!user) return router.replace("/login");
    const allowed = workspacesFor(user.roles);
    const asked = splitWorkspace(path).workspace;
    const ws = allowed.find((w) => w.slug === asked?.slug) ?? allowed[0];
    router.replace(ws ? `/${ws.slug}${ws.home}` : "/security");
  }, [loading, user, path, router]);
  return <Skeleton className="h-40" />;
}
