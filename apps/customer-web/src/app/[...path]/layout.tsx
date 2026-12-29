import type { ReactNode } from "react";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { load } from "./load";

/**
 * Any address no route matched: a CMS page, a managed redirect, or nothing. Decided here, before the loading screen
 * streams, so redirects go out as real 301/307 responses and unknown addresses as a real 404.
 */
export default async function Layout({ children, params }: { children: ReactNode; params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const { page, redirect: r } = await load(path);
  if (r) return r.status === 301 ? permanentRedirect(r.to) : redirect(r.to);
  if (!page || !Array.isArray(page.blocks)) notFound();
  return children;
}
