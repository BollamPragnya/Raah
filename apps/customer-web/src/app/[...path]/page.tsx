import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { Blocks, type Block } from "@/components/common/blocks";
import { load } from "./load";

export async function generateMetadata({ params }: PageProps<"/[...path]">): Promise<Metadata> {
  const { path } = await params;
  const { page } = await load(path);
  if (!page) return { title: "Page not found" };
  const image = page.seo?.image ? page.media?.[page.seo.image] : undefined;
  return {
    title: page.seo?.title ?? page.title,
    description: page.seo?.description,
    openGraph: image ? { images: [{ url: image.url, width: image.width ?? undefined, height: image.height ?? undefined, alt: image.alt ?? undefined }] } : undefined,
  };
}

export default async function CatchAll({ params }: PageProps<"/[...path]">) {
  const { path } = await params;
  const { page, redirect: r } = await load(path);
  if (r) return r.status === 301 ? permanentRedirect(r.to) : redirect(r.to);
  if (!page || !Array.isArray(page.blocks)) notFound();
  const blocks = page.blocks as Block[];
  // The hero block carries the page's h1; pages without one get the title as their h1.
  const hasHero = blocks.some((b) => b.type === "hero");
  return (
    <div className="space-y-8">
      {!hasHero && <h1 className="text-4xl font-bold tracking-tight">{page.title}</h1>}
      <Blocks blocks={blocks} media={page.media} collections={page.collections} />
    </div>
  );
}
