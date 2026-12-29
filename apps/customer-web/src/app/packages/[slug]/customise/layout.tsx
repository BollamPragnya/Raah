import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { requirePublic } from "@/lib/require-public";
import type { PackageDetail } from "@/types/api";

/** Only customisable packages have this page; checked before streaming so the others answer 404. */
export default async function Layout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = await requirePublic<PackageDetail>(`packages/${slug}`, 300);
  if (!p.customisable) notFound();
  return children;
}
