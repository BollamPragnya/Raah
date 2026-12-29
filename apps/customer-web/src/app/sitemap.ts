import type { MetadataRoute } from "next";
import { publicGet } from "@/lib/public-api";
import { linkVisible } from "@/lib/service-routes";
import { getServices } from "@/lib/services-server";

/** URL list comes from the API so it always matches what is actually published. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const [listed, services] = await Promise.all([publicGet<Array<{ loc: string; lastmod: string }>>("seo/sitemap", 3600), getServices()]);
  const entries = listed ?? [];
  return [
    { url: base, changeFrequency: "daily", priority: 1 },
    ...["/destinations", "/search?type=package"].filter((p) => linkVisible(services, p)).map((p) => ({ url: `${base}${p}`, changeFrequency: "weekly" as const })),
    ...["/contact-us", "/faq", "/privacy-policy", "/terms-and-conditions", "/refund-and-cancellation-policy", "/service-delivery-policy"].map((p) => ({ url: `${base}${p}`, changeFrequency: "monthly" as const })),
    ...entries.map((e) => ({ url: e.loc, lastModified: new Date(e.lastmod) })),
  ];
}
