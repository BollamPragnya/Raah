import "server-only";
import type { CollectionCards } from "@/components/common/blocks";
import { publicGet } from "@/lib/public-api";
import type { Media } from "@/types/api";

export interface CmsPage {
  slug: string;
  title: string;
  blocks: unknown;
  seo: { title?: string; description?: string; image?: string } | null;
  media?: Record<string, Media>;
  collections?: Record<string, CollectionCards>;
}
interface Resolved {
  toPath: string | null;
  status: number;
}

/** Anything not matched by a real route: a CMS page, a managed redirect, or a 404. */
export async function load(path: string[]) {
  const full = `/${path.join("/")}`;
  if (path.length === 1) {
    const page = await publicGet<CmsPage>(`pages/${encodeURIComponent(path[0]!)}`, 300);
    if (page) return { page };
  }
  const r = await publicGet<Resolved>(`redirects/resolve?path=${encodeURIComponent(full)}`, 60);
  return { redirect: r?.toPath ? { to: r.toPath, status: r.status } : undefined };
}
