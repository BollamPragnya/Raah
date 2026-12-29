import { ArrowRight, ChevronDown, Quote } from "lucide-react";
import Link from "next/link";
import sanitizeHtml from "sanitize-html";
import { GalleryGrid } from "@/components/common/gallery-grid";
import { Photo, Stars } from "@/components/common/media";
import { DestinationCard, HitCard } from "@/components/search/cards";
import { cx } from "@/components/ui/kit";
import { rupees } from "@/lib/format";
import { publicGet } from "@/lib/public-api";
import type { DestinationSummary, Media, SearchResponse } from "@/types/api";

type BlockMedia = { mediaId: string; alt?: string };
export type Block =
  | { type: "hero"; heading: string; subheading?: string; image?: BlockMedia; cta?: { label: string; href: string } }
  | { type: "heading"; text: string; level?: 2 | 3 }
  | { type: "richText"; html: string }
  | { type: "image"; image: BlockMedia; caption?: string; size?: "normal" | "wide" }
  | { type: "gallery"; images: BlockMedia[] }
  | { type: "collection"; heading?: string; collectionId: string; limit?: number }
  | { type: "cta"; heading: string; body?: string; button: { label: string; href: string } }
  | { type: "packageGrid"; heading?: string; packageIds: string[] }
  | { type: "destinationGrid"; heading?: string; destinationIds: string[] }
  | { type: "faq"; items: Array<{ question: string; answer: string }> }
  | { type: "testimonial"; quote: string; author: string };

/** Editors write HTML; only a small set of formatting tags survives, links are forced to be safe. */
export const cleanHtml = (html: string): string =>
  sanitizeHtml(html, {
    allowedTags: ["p", "br", "strong", "b", "em", "i", "u", "ul", "ol", "li", "a", "h2", "h3", "h4", "blockquote", "hr"],
    allowedAttributes: { a: ["href", "title", "rel"] }, // rel is set by the transform below
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowProtocolRelative: false,
    transformTags: { a: sanitizeHtml.simpleTransform("a", { rel: "noopener noreferrer nofollow" }) },
  });

/** Only same-site paths and http(s) links; anything else (javascript:, data:) is dropped. */
export const safeHref = (href: string): string => (href.startsWith("/") && !href.startsWith("//") ? href : /^https?:\/\//i.test(href) ? href : "/");

export interface CollectionCards {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  items: Array<{ type: string; id: string; slug: string; href: string; title: string; summary: string | null; basePricePaise: number | null; ratingAvg: number | null; ratingCount: number; image: Media | null }>;
}

/** Section headings share one look: a short coral rule above a bold, tight title. */
const H2 = "text-2xl font-extrabold tracking-tight sm:text-[1.7rem] before:mb-2 before:block before:h-1 before:w-10 before:rounded-full before:bg-accent";

/** The page's own alt text for an image wins over the one saved on the photo; decorative images get "". */
const withAlt = (m: Media | undefined, ref?: BlockMedia): Media | undefined => (m ? { ...m, alt: ref?.alt ?? m.alt } : undefined);

export async function Blocks({ blocks, media = {}, collections = {} }: { blocks: Block[]; media?: Record<string, Media>; collections?: Record<string, CollectionCards> }) {
  const needPackages = blocks.some((b) => b.type === "packageGrid");
  const needDestinations = blocks.some((b) => b.type === "destinationGrid");
  const [packages, destinations] = await Promise.all([
    needPackages ? publicGet<SearchResponse>("search?type=package&pageSize=50", 120) : null,
    needDestinations ? publicGet<DestinationSummary[]>("destinations", 300) : null,
  ]);

  return (
    <div className="space-y-10">
      {blocks.map((b, i) => {
        switch (b.type) {
          case "hero":
            return (
              <section key={i} className="relative isolate flex min-h-[340px] flex-col justify-end overflow-hidden rounded-[1.25rem] bg-gradient-to-br from-[#062a46] to-primary px-6 py-12 text-white shadow-[var(--shadow-lift)] sm:min-h-[420px] sm:px-12 sm:py-16">
                {b.image && media[b.image.mediaId] && (
                  <>
                    <Photo media={withAlt(media[b.image.mediaId], b.image)} priority={i === 0} className="absolute inset-0 -z-10 size-full" />
                    <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-[#062a46]/85 via-[#062a46]/45 to-transparent" />
                    <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-1/2 bg-gradient-to-t from-black/40 to-transparent" />
                  </>
                )}
                <p className="mb-3 inline-flex w-fit items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-accent"><span className="size-1.5 rounded-full bg-accent" />Travel guide</p>
                <h1 className="max-w-3xl text-4xl font-extrabold leading-[1.1] tracking-tight sm:text-5xl">{b.heading}</h1>
                {b.subheading && <p className="mt-4 max-w-xl text-base text-white/90 sm:text-lg">{b.subheading}</p>}
                {b.cta && (
                  <Link href={safeHref(b.cta.href)} className="mt-7 inline-flex w-fit items-center gap-2 rounded-xl bg-accent px-6 py-3 font-semibold text-white shadow-[0_8px_18px_-8px_rgb(217_63_46/0.7)] transition hover:bg-accent-hover">
                    {b.cta.label} <ArrowRight className="size-4" aria-hidden />
                  </Link>
                )}
              </section>
            );
          case "richText":
            return <div key={i} className="prose-content max-w-3xl space-y-4 text-[15px] leading-8 text-foreground/85 [&_strong]:text-foreground [&_blockquote]:border-l-4 [&_blockquote]:border-accent [&_blockquote]:pl-4 [&_blockquote]:italic [&_a]:text-primary [&_a]:underline [&_h2]:text-2xl [&_h2]:font-bold [&_h3]:text-xl [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6" dangerouslySetInnerHTML={{ __html: cleanHtml(b.html) }} />;
          case "cta":
            return (
              <section key={i} className="relative isolate flex flex-col items-start justify-between gap-5 overflow-hidden rounded-[1.25rem] bg-gradient-to-br from-primary-hover to-primary p-7 text-white sm:flex-row sm:items-center sm:p-10">
                <span aria-hidden className="absolute -right-16 -top-16 -z-10 size-56 rounded-full bg-white/10" />
                <span aria-hidden className="absolute -bottom-20 right-40 -z-10 size-48 rounded-full bg-white/5" />
                <div>
                  <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{b.heading}</h2>
                  {b.body && <p className="mt-2 max-w-lg text-white/85">{b.body}</p>}
                </div>
                <Link href={safeHref(b.button.href)} className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-accent px-6 py-3 font-semibold text-white shadow-[0_8px_18px_-8px_rgb(0_0_0/0.5)] transition hover:bg-accent-hover">
                  {b.button.label} <ArrowRight className="size-4" aria-hidden />
                </Link>
              </section>
            );
          case "faq":
            return (
              <section key={i} className="max-w-3xl space-y-3">
                <h2 className={H2}>Good to know</h2>
                {b.items.map((f) => (
                  <details key={f.question} className="group rounded-xl border border-border bg-surface shadow-card open:border-primary/30">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 font-semibold [&::-webkit-details-marker]:hidden">
                      {f.question}
                      <ChevronDown className="size-5 shrink-0 text-primary transition-transform group-open:rotate-180" aria-hidden />
                    </summary>
                    <p className="whitespace-pre-line px-4 pb-4 text-sm leading-6 text-muted">{f.answer}</p>
                  </details>
                ))}
              </section>
            );
          case "testimonial":
            return (
              <figure key={i} className="relative max-w-2xl rounded-2xl border border-border bg-surface p-7 pl-16 shadow-card">
                <Quote className="absolute left-6 top-7 size-7 text-accent" aria-hidden />
                <blockquote className="text-lg font-medium leading-8">{b.quote}</blockquote>
                <figcaption className="mt-3 text-sm font-semibold text-primary-ink">{b.author}</figcaption>
              </figure>
            );
          case "packageGrid": {
            const hits = (packages?.hits ?? []).filter((h) => b.packageIds.includes(h.id));
            return hits.length === 0 ? null : (
              <section key={i} className="space-y-4">
                {b.heading && <h2 className={H2}>{b.heading}</h2>}
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {hits.map((h) => (
                    <HitCard key={h.id} hit={h} />
                  ))}
                </div>
              </section>
            );
          }
          case "destinationGrid": {
            const ds = (destinations ?? []).filter((d) => b.destinationIds.includes(d.id));
            return ds.length === 0 ? null : (
              <section key={i} className="space-y-4">
                {b.heading && <h2 className={H2}>{b.heading}</h2>}
                <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                  {ds.map((d) => (
                    <DestinationCard key={d.id} d={d} />
                  ))}
                </div>
              </section>
            );
          }
          case "heading":
            return b.level === 3 ? (
              <h3 key={i} className="text-xl font-bold tracking-tight">{b.text}</h3>
            ) : (
              <h2 key={i} className={H2}>{b.text}</h2>
            );
          case "image": {
            const m = withAlt(media[b.image.mediaId], b.image);
            return !m ? null : (
              <figure key={i} className={cx("space-y-2", b.size === "wide" ? "" : "max-w-3xl")}>
                <Photo media={m} className={cx("w-full rounded-2xl shadow-card", b.size === "wide" ? "max-h-[520px]" : "max-h-[440px]")} />
                {b.caption && <figcaption className="border-l-2 border-accent pl-3 text-sm italic text-muted">{b.caption}</figcaption>}
              </figure>
            );
          }
          case "gallery": {
            const shown = b.images.map((ref) => withAlt(media[ref.mediaId], ref)).filter((m): m is Media => !!m);
            return shown.length === 0 ? null : <GalleryGrid key={i} items={shown.map((m) => ({ ...m, kind: "image" as const, embed: false, mime: "image/webp", caption: null }))} />;
          }
          case "collection": {
            const c = collections[b.collectionId];
            const items = (c?.items ?? []).slice(0, b.limit ?? 24);
            return items.length === 0 ? null : (
              <section key={i} className="space-y-4">
                <div>
                  <h2 className={H2}>{b.heading ?? c!.name}</h2>
                  {!b.heading && c!.description && <p className="text-sm text-muted">{c!.description}</p>}
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((it) => (
                    <Link key={`${it.type}:${it.id}`} href={it.href} className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-card transition hover:-translate-y-1 hover:shadow-[var(--shadow-lift)]">
                      <div className="relative overflow-hidden">
                        <Photo media={it.image} seed={it.slug} className="aspect-[4/3] w-full transition-transform duration-500 group-hover:scale-105" />
                        <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-semibold capitalize text-primary-ink shadow-sm">{it.type.toLowerCase()}</span>
                      </div>
                      <div className="flex flex-1 flex-col gap-1 p-4">
                        <p className="font-bold group-hover:text-primary">{it.title}</p>
                        {it.summary && <p className="line-clamp-2 text-sm text-muted">{it.summary}</p>}
                        <div className="mt-auto flex items-end justify-between border-t border-border pt-3">
                          <Stars avg={it.ratingAvg} count={it.ratingCount} />
                          {!it.href.startsWith("/packages/") && it.basePricePaise !== null && (
                            <span className="text-right leading-tight">
                              <span className="block text-[10px] font-bold uppercase tracking-wider text-muted">From</span>
                              <strong className="text-lg">{rupees(it.basePricePaise)}</strong>
                            </span>
                          )}
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            );
          }
          default:
            return null; // unknown blocks (an older storefront and a newer API) are skipped
        }
      })}
    </div>
  );
}
