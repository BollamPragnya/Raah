import "server-only";
import { notFound } from "next/navigation";
import { publicGet } from "./public-api";

/**
 * For a detail page's layout: loads the item (the page's own identical request is served from the same cache) and
 * answers "not found" before any loading screen is streamed, so a missing item gets a real 404 status.
 */
export async function requirePublic<T>(path: string, revalidate: number): Promise<T> {
  const item = await publicGet<T>(path, revalidate);
  if (!item) notFound();
  return item;
}
