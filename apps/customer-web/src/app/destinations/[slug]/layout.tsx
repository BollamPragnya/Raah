import type { ReactNode } from "react";
import { requirePublic } from "@/lib/require-public";

/** Checks the item exists before the loading screen streams, so a missing one answers with a real 404 status. */
export default async function Layout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await requirePublic(`destinations/${slug}`, 300);
  return children;
}
