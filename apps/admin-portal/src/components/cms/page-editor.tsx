"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Eye, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { GalleryField, ImageField } from "@/components/catalogue/media-fields";
import { PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, Select, Skeleton, Textarea } from "@/components/ui/kit";
import { useGuardedEdit } from "@/hooks/use-guarded-edit";
import { blockedTitle, type PageErrors, pageAddressError, pageFormErrors, slugTyping, titleError } from "@/lib/admin-form-validation";
import { normaliseSearch } from "@/lib/admin-input-validation";
import { api, ApiError, errorText } from "@/lib/api";
import { dateTime, statusLabel } from "@/lib/format";
import { confirmDialog } from "@/components/ui/confirm";

/* The CMS page editor (K15). Blocks mirror the API's block schemas; the API validates and cleans them again on save. */

type Media = { mediaId: string; alt?: string };
type LinkV = { label: string; href: string };
export type Block =
  | { type: "hero"; heading: string; subheading?: string; image?: Media; cta?: LinkV }
  | { type: "heading"; text: string; level?: 2 | 3 }
  | { type: "richText"; html: string }
  | { type: "image"; image: Media; caption?: string; size?: "normal" | "wide" }
  | { type: "gallery"; images: Media[] }
  | { type: "cta"; heading: string; body?: string; button: LinkV }
  | { type: "packageGrid"; heading?: string; packageIds: string[] }
  | { type: "destinationGrid"; heading?: string; destinationIds: string[] }
  | { type: "collection"; heading?: string; collectionId: string; limit?: number }
  | { type: "faq"; items: Array<{ question: string; answer: string }> }
  | { type: "testimonial"; quote: string; author: string };
type BlockType = Block["type"];

interface MediaView {
  id: string;
  url: string | null;
  alt: string | null;
  width: number | null;
  height: number | null;
}
interface PageView {
  id: string;
  slug: string;
  title: string;
  status: string;
  publishedAt: string | null;
  hasDraft: boolean;
  blocks: Block[];
  seo: { title?: string; description?: string; image?: string } | null;
  media: Record<string, MediaView>;
  collections: Record<string, { name: string; cards: Array<{ title: string }> }>;
}
interface Issue {
  path: string;
  message: string;
}

const LABEL: Record<BlockType, string> = {
  hero: "Hero banner",
  heading: "Heading",
  richText: "Text",
  image: "Image",
  gallery: "Photo gallery",
  cta: "Call to action",
  packageGrid: "Packages",
  destinationGrid: "Destinations",
  collection: "Collection",
  faq: "Questions and answers",
  testimonial: "Testimonial",
};

const blank = (type: BlockType): Block => {
  switch (type) {
    case "hero": return { type, heading: "" };
    case "heading": return { type, text: "", level: 2 };
    case "richText": return { type, html: "" };
    case "image": return { type, image: { mediaId: "" }, size: "normal" };
    case "gallery": return { type, images: [] };
    case "cta": return { type, heading: "", button: { label: "", href: "/" } };
    case "packageGrid": return { type, packageIds: [] };
    case "destinationGrid": return { type, destinationIds: [] };
    case "collection": return { type, collectionId: "" };
    case "faq": return { type, items: [{ question: "", answer: "" }] };
    case "testimonial": return { type, quote: "", author: "" };
  }
};

/** Drops empty optional parts so the API sees exactly what the editor means (an empty optional link is "no link"). */
function tidy(b: Block): Block {
  const opt = (s?: string) => (s?.trim() ? s : undefined);
  switch (b.type) {
    case "hero": return { ...b, subheading: opt(b.subheading), image: b.image?.mediaId ? b.image : undefined, cta: b.cta?.label.trim() || b.cta?.href.trim() ? b.cta : undefined };
    case "cta": return { ...b, body: opt(b.body) };
    case "image": return { ...b, caption: opt(b.caption) };
    case "packageGrid":
    case "destinationGrid":
    case "collection": return { ...b, heading: opt(b.heading) };
    default: return b;
  }
}

const issuesOf = (e: unknown): Issue[] => (e instanceof ApiError && e.code === "CAT_BLOCK_INVALID" && Array.isArray(e.problem.errors) ? (e.problem.errors as Issue[]) : []);

/** New page: title and address first; blocks come next, in the editor. */
export function NewPage() {
  const router = useRouter();
  const [f, setF] = useState({ title: "", slug: "" });
  const [errors, setErrors] = useState<PageErrors>({});
  const guarded = useGuardedEdit();
  const create = useMutation({
    mutationFn: (page: { title: string; slug: string }) => api<{ id: string }>("admin/content/pages", { method: "POST", body: { title: page.title, slug: page.slug, blocks: [] } }),
    onSuccess: (r) => router.replace(`/catalogue/pages/${r.id}`),
  });
  const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  return (
    <div className="max-w-xl space-y-4">
      <PageHeader title="New page" subtitle="Landing and information pages built from blocks. It stays a draft until you publish it." />
      <Card className="space-y-4 p-5">
        <form
          className="space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (create.isPending) return;
            const page = { title: normaliseSearch(f.title), slug: f.slug };
            const found = pageFormErrors(page);
            setF(page);
            setErrors(found);
            if (Object.values(found).some(Boolean)) return;
            create.mutate(page);
          }}
        >
          <Field label="Title" error={errors.title}>
            <Input
              required
              maxLength={160}
              value={f.title}
              aria-invalid={!!errors.title}
              onChange={(e) => {
                const next = guarded(e, f.title, blockedTitle);
                // The address follows the title until someone writes their own. A refused edit changes neither.
                const follows = !f.slug || f.slug === slugify(f.title);
                setF((s) => (next.refused ? s : { title: next.value, slug: s.slug && s.slug !== slugify(s.title) ? s.slug : slugify(next.value) }));
                setErrors((current) => ({ ...current, title: next.error, ...(follows && !next.refused ? { slug: undefined } : {}) }));
              }}
              onBlur={() => {
                const title = normaliseSearch(f.title);
                setF((s) => ({ ...s, title }));
                setErrors((current) => ({ ...current, title: titleError(title) }));
              }}
            />
          </Field>
          <Field label="Address" hint="Lower-case words joined by hyphens; the page lives at /<address>" error={errors.slug}>
            <Input
              required
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              maxLength={80}
              value={f.slug}
              aria-invalid={!!errors.slug}
              onChange={(e) => {
                const next = guarded(e, f.slug, slugTyping);
                setF((s) => ({ ...s, slug: next.value }));
                setErrors((current) => ({ ...current, slug: next.error }));
              }}
              onBlur={() => setErrors((current) => ({ ...current, slug: pageAddressError(f.slug) }))}
            />
          </Field>
          {create.error && <Alert>{errorText(create.error)}</Alert>}
          <Button type="submit" loading={create.isPending}>
            Create and add blocks
          </Button>
        </form>
      </Card>
    </div>
  );
}

export function PageEditor({ id }: { id: string }) {
  const q = useQuery({ queryKey: ["cms-page", id], queryFn: () => api<PageView>(`admin/cms/pages/${id}/blocks`) });
  if (q.isLoading) return <Skeleton className="h-96" />;
  if (q.error || !q.data) return <Alert>{errorText(q.error)}</Alert>;
  // Keyed by page only: a save or publish refreshes the badges in place and keeps the editor (and its messages).
  return <Editor key={q.data.id} page={q.data} />;
}

function Editor({ page }: { page: PageView }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState(page.title);
  const [slug, setSlug] = useState(page.slug);
  const [seo, setSeo] = useState({ title: page.seo?.title ?? "", description: page.seo?.description ?? "", image: page.seo?.image ?? "" });
  const [blocks, setBlocks] = useState<Block[]>(page.blocks);
  const [dirty, setDirty] = useState(false);
  const [adding, setAdding] = useState<BlockType>("richText");
  const [preview, setPreview] = useState<{ blocks: Block[]; media: Record<string, MediaView> }>();

  const change = (next: Block[]) => {
    setBlocks(next);
    setDirty(true);
  };
  const update = (i: number, b: Block) => change(blocks.map((x, j) => (j === i ? b : x)));
  const move = (i: number, by: number) => {
    const n = [...blocks];
    const [b] = n.splice(i, 1);
    n.splice(i + by, 0, b!);
    change(n);
  };

  const save = useMutation({
    mutationFn: () =>
      api<PageView>(`admin/cms/pages/${page.id}/blocks`, {
        method: "PUT",
        body: { blocks: blocks.map(tidy), title: title.trim(), slug, seo: { title: seo.title.trim(), description: seo.description.trim(), image: seo.image || undefined } },
      }),
    onSuccess: (r) => {
      // Show what was stored: the API removes unsafe HTML (scripts, event handlers) from text blocks.
      setBlocks(r.blocks);
      setDirty(false);
      qc.setQueryData(["cms-page", page.id], r);
      qc.invalidateQueries({ queryKey: ["content", "pages"] });
    },
  });
  const publish = useMutation({
    mutationFn: (action: "publish" | "unpublish") => api(`admin/content/pages/${page.id}/${action}`, { method: "POST", body: {} }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cms-page", page.id] });
      qc.invalidateQueries({ queryKey: ["content", "pages"] });
    },
  });
  const check = useMutation({
    mutationFn: () => api<{ blocks: Block[]; media: Record<string, MediaView> }>("admin/cms/preview", { method: "POST", body: { blocks: blocks.map(tidy) } }),
    onSuccess: setPreview,
  });

  const issues = [...issuesOf(save.error), ...issuesOf(check.error)];
  const issuesFor = (i: number) => issues.filter((x) => x.path === String(i) || x.path.startsWith(`${i}.`));
  const otherError = [save.error, check.error, publish.error].find((e) => e && issuesOf(e).length === 0);

  return (
    <div className="space-y-5">
      <Link href="/catalogue/pages" className="text-sm text-primary hover:underline">
        ← All pages
      </Link>
      <PageHeader title={title || "Untitled page"} subtitle={`/${slug}`}>
        <Badge tone={page.status === "PUBLISHED" ? "success" : "warning"}>{statusLabel(page.status)}</Badge>
        {page.hasDraft && page.status === "PUBLISHED" && <Badge tone="info">Unpublished changes</Badge>}
      </PageHeader>

      <div className="grid gap-5 xl:grid-cols-[1fr_22rem]">
        <div className="space-y-3">
          {blocks.length === 0 && <Card className="p-6 text-center text-sm text-muted">No blocks yet. Add the first one below: a hero banner is a good start.</Card>}
          {blocks.map((b, i) => (
            <Card key={i} className="space-y-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold">
                  {i + 1}. {LABEL[b.type]}
                </h3>
                <span className="flex gap-1">
                  <Button variant="ghost" className="px-2" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="size-4" aria-hidden /></Button>
                  <Button variant="ghost" className="px-2" aria-label="Move down" disabled={i === blocks.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-4" aria-hidden /></Button>
                  <Button variant="ghost" className="px-2 text-danger" aria-label="Remove block" onClick={async () => (await confirmDialog(`Remove this ${LABEL[b.type].toLowerCase()} block?`)) && change(blocks.filter((_, j) => j !== i))}><Trash2 className="size-4" aria-hidden /></Button>
                </span>
              </div>
              <BlockForm block={b} onChange={(nb) => update(i, nb)} />
              {issuesFor(i).length > 0 && (
                <Alert>
                  {issuesFor(i).map((x) => (
                    <span key={x.path + x.message} className="block">
                      {x.path.split(".").slice(1).join(" › ") || "Block"}: {x.message}
                    </span>
                  ))}
                </Alert>
              )}
            </Card>
          ))}
          <Card className="flex flex-wrap items-end gap-3 p-4">
            <Field label="Add a block">
              <Select value={adding} onChange={(e) => setAdding(e.target.value as BlockType)} className="w-60">
                {(Object.keys(LABEL) as BlockType[]).map((t) => (
                  <option key={t} value={t}>
                    {LABEL[t]}
                  </option>
                ))}
              </Select>
            </Field>
            <Button variant="secondary" disabled={blocks.length >= 60} onClick={() => change([...blocks, blank(adding)])}>
              <Plus className="size-4" aria-hidden /> Add
            </Button>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="space-y-3 p-4 xl:sticky xl:top-4">
            <Field label="Title">
              <Input required maxLength={160} value={title} onChange={(e) => { setTitle(e.target.value); setDirty(true); }} />
            </Field>
            <Field label="Address" hint="The page lives at /<address>">
              <Input pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={80} value={slug} onChange={(e) => { setSlug(e.target.value); setDirty(true); }} />
            </Field>
            <details className="rounded-xl border border-border p-3">
              <summary className="cursor-pointer text-sm font-semibold">Search and sharing</summary>
              <div className="mt-3 space-y-3">
                <Field label="Search title" hint="Up to 70 characters">
                  <Input maxLength={70} value={seo.title} onChange={(e) => { setSeo((s) => ({ ...s, title: e.target.value })); setDirty(true); }} />
                </Field>
                <Field label="Search description" hint="Up to 200 characters">
                  <Textarea maxLength={200} value={seo.description} onChange={(e) => { setSeo((s) => ({ ...s, description: e.target.value })); setDirty(true); }} />
                </Field>
                <p className="text-sm font-semibold">Sharing image</p>
                <ImageField purpose="CMS" value={seo.image} onChange={(v) => { setSeo((s) => ({ ...s, image: v })); setDirty(true); }} />
              </div>
            </details>
            {otherError && <Alert>{errorText(otherError)}</Alert>}
            {issues.length > 0 && <Alert>Some blocks need attention; see the messages under them.</Alert>}
            {save.isSuccess && !dirty && <Alert tone="success">Draft saved. Publish to put it on the site.</Alert>}
            <div className="flex flex-wrap gap-2">
              <Button loading={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>Save draft</Button>
              <Button variant="secondary" loading={check.isPending} onClick={() => check.mutate()}><Eye className="size-4" aria-hidden /> Preview</Button>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-border pt-3">
              <Button variant="secondary" disabled={dirty} loading={publish.isPending && publish.variables === "publish"} onClick={() => publish.mutate("publish")}>
                {page.status === "PUBLISHED" ? "Publish changes" : "Publish"}
              </Button>
              {page.status === "PUBLISHED" && (
                <Button variant="ghost" className="text-danger" onClick={async () => (await confirmDialog("Take this page off the site?")) && publish.mutate("unpublish")}>Unpublish</Button>
              )}
            </div>
            {dirty && <p className="text-xs text-muted">Save the draft before publishing.</p>}
            {page.publishedAt && <p className="text-xs text-muted">Last published {dateTime(page.publishedAt)}</p>}
          </Card>
        </div>
      </div>

      {preview && (
        <Card className="space-y-2 p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Preview</h2>
            <Button variant="ghost" aria-label="Close preview" onClick={() => setPreview(undefined)}><X className="size-4" aria-hidden /></Button>
          </div>
          <p className="text-xs text-muted">How the content reads after the server has checked and cleaned it. The site applies its own styling.</p>
          <article className="prose max-w-none space-y-4 rounded-xl border border-border p-5">
            <h1 className="text-2xl font-bold">{title}</h1>
            {preview.blocks.map((b, i) => <PreviewBlock key={i} b={b} media={preview.media} />)}
          </article>
        </Card>
      )}
    </div>
  );
}

function Img({ m, media }: { m?: Media; media: Record<string, MediaView> }) {
  const v = m ? media[m.mediaId] : undefined;
  if (!v?.url) return null;
  // eslint-disable-next-line @next/next/no-img-element -- preview only; media host varies by environment
  return <img src={v.url} alt={m?.alt ?? v.alt ?? ""} className="max-h-72 rounded-lg object-cover" />;
}

function PreviewBlock({ b, media }: { b: Block; media: Record<string, MediaView> }) {
  switch (b.type) {
    case "hero":
      return (
        <section className="rounded-xl bg-surface-2 p-5">
          <Img m={b.image} media={media} />
          <p className="mt-2 text-xl font-bold">{b.heading}</p>
          {b.subheading && <p className="text-muted">{b.subheading}</p>}
          {b.cta && <p className="mt-2 font-semibold text-primary">{b.cta.label} → {b.cta.href}</p>}
        </section>
      );
    case "heading":
      return b.level === 3 ? <h3 className="text-lg font-bold">{b.text}</h3> : <h2 className="text-xl font-bold">{b.text}</h2>;
    case "richText":
      // Cleaned by the API (sanitize-html) before it is returned.
      return <div dangerouslySetInnerHTML={{ __html: b.html }} />;
    case "image":
      return (
        <figure>
          <Img m={b.image} media={media} />
          {b.caption && <figcaption className="text-sm text-muted">{b.caption}</figcaption>}
        </figure>
      );
    case "gallery":
      return <div className="grid grid-cols-3 gap-2">{b.images.map((m) => <Img key={m.mediaId} m={m} media={media} />)}</div>;
    case "cta":
      return (
        <section className="rounded-xl border border-border p-4">
          <p className="font-bold">{b.heading}</p>
          {b.body && <p>{b.body}</p>}
          <p className="font-semibold text-primary">{b.button.label} → {b.button.href}</p>
        </section>
      );
    case "packageGrid":
      return <p className="text-muted">[{b.heading ?? "Packages"}: {b.packageIds.length} package cards]</p>;
    case "destinationGrid":
      return <p className="text-muted">[{b.heading ?? "Destinations"}: {b.destinationIds.length} destination cards]</p>;
    case "collection":
      return <p className="text-muted">[{b.heading ?? "Collection"}: cards from the collection]</p>;
    case "faq":
      return (
        <dl className="space-y-2">
          {b.items.map((x, i) => (
            <div key={i}>
              <dt className="font-semibold">{x.question}</dt>
              <dd>{x.answer}</dd>
            </div>
          ))}
        </dl>
      );
    case "testimonial":
      return (
        <blockquote className="border-l-4 border-primary pl-4 italic">
          “{b.quote}” <span className="not-italic text-muted">— {b.author}</span>
        </blockquote>
      );
  }
}

function LinkFields({ value, onChange, optional }: { value?: LinkV; onChange: (v: LinkV) => void; optional?: boolean }) {
  const v = value ?? { label: "", href: "" };
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={optional ? "Button text (optional)" : "Button text"}>
        <Input maxLength={60} value={v.label} onChange={(e) => onChange({ ...v, label: e.target.value })} />
      </Field>
      <Field label="Button link" hint="/path, https://..., mailto: or tel:">
        <Input maxLength={300} value={v.href} onChange={(e) => onChange({ ...v, href: e.target.value })} />
      </Field>
    </div>
  );
}

function BlockForm({ block: b, onChange }: { block: Block; onChange: (b: Block) => void }) {
  switch (b.type) {
    case "hero":
      return (
        <div className="space-y-3">
          <Field label="Heading"><Input maxLength={120} value={b.heading} onChange={(e) => onChange({ ...b, heading: e.target.value })} /></Field>
          <Field label="Subheading (optional)"><Input maxLength={240} value={b.subheading ?? ""} onChange={(e) => onChange({ ...b, subheading: e.target.value })} /></Field>
          <p className="text-sm font-semibold">Background image (optional)</p>
          <ImageField purpose="CMS" value={b.image?.mediaId ?? ""} onChange={(id) => onChange({ ...b, image: id ? { mediaId: id } : undefined })} />
          <LinkFields optional value={b.cta} onChange={(cta) => onChange({ ...b, cta })} />
        </div>
      );
    case "heading":
      return (
        <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
          <Field label="Text"><Input maxLength={160} value={b.text} onChange={(e) => onChange({ ...b, text: e.target.value })} /></Field>
          <Field label="Level">
            <Select value={b.level ?? 2} onChange={(e) => onChange({ ...b, level: Number(e.target.value) as 2 | 3 })}>
              <option value={2}>Section</option>
              <option value={3}>Sub-section</option>
            </Select>
          </Field>
        </div>
      );
    case "richText":
      return (
        <Field label="Text" hint="HTML: p, h2, h3, ul, ol, li, strong, em, a. Anything else is removed when saved.">
          <Textarea className="min-h-40 font-mono text-xs" maxLength={20_000} value={b.html} onChange={(e) => onChange({ ...b, html: e.target.value })} />
        </Field>
      );
    case "image":
      return (
        <div className="space-y-3">
          <ImageField purpose="CMS" value={b.image.mediaId} onChange={(id) => onChange({ ...b, image: { mediaId: id } })} />
          <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
            <Field label="Caption (optional)"><Input maxLength={200} value={b.caption ?? ""} onChange={(e) => onChange({ ...b, caption: e.target.value })} /></Field>
            <Field label="Width">
              <Select value={b.size ?? "normal"} onChange={(e) => onChange({ ...b, size: e.target.value as "normal" | "wide" })}>
                <option value="normal">Text width</option>
                <option value="wide">Full width</option>
              </Select>
            </Field>
          </div>
        </div>
      );
    case "gallery":
      return (
        <GalleryField
          purpose="CMS"
          videos={false}
          value={JSON.stringify(b.images)}
          onChange={(json) => onChange({ ...b, images: (JSON.parse(json) as Media[]).map((m) => ({ mediaId: m.mediaId })) })}
        />
      );
    case "cta":
      return (
        <div className="space-y-3">
          <Field label="Heading"><Input maxLength={120} value={b.heading} onChange={(e) => onChange({ ...b, heading: e.target.value })} /></Field>
          <Field label="Text (optional)"><Textarea maxLength={400} value={b.body ?? ""} onChange={(e) => onChange({ ...b, body: e.target.value })} /></Field>
          <LinkFields value={b.button} onChange={(button) => onChange({ ...b, button })} />
        </div>
      );
    case "packageGrid":
      return (
        <div className="space-y-3">
          <Field label="Heading (optional)"><Input maxLength={120} value={b.heading ?? ""} onChange={(e) => onChange({ ...b, heading: e.target.value })} /></Field>
          <ContentPicker type="packages" ids={b.packageIds} max={24} onChange={(packageIds) => onChange({ ...b, packageIds })} />
        </div>
      );
    case "destinationGrid":
      return (
        <div className="space-y-3">
          <Field label="Heading (optional)"><Input maxLength={120} value={b.heading ?? ""} onChange={(e) => onChange({ ...b, heading: e.target.value })} /></Field>
          <ContentPicker type="destinations" ids={b.destinationIds} max={24} onChange={(destinationIds) => onChange({ ...b, destinationIds })} />
        </div>
      );
    case "collection":
      return (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
            <Field label="Heading (optional)"><Input maxLength={120} value={b.heading ?? ""} onChange={(e) => onChange({ ...b, heading: e.target.value })} /></Field>
            <Field label="Show at most">
              <Input type="number" min={1} max={24} value={b.limit ?? ""} placeholder="All" onChange={(e) => onChange({ ...b, limit: e.target.value ? Number(e.target.value) : undefined })} />
            </Field>
          </div>
          <ContentPicker type="collections" ids={b.collectionId ? [b.collectionId] : []} max={1} onChange={(ids) => onChange({ ...b, collectionId: ids[0] ?? "" })} />
          <p className="text-xs text-muted">Only published collections show on the site; manage them under Content › Collections.</p>
        </div>
      );
    case "faq":
      return (
        <div className="space-y-3">
          {b.items.map((x, i) => (
            <div key={i} className="space-y-2 rounded-xl border border-border p-3">
              <Field label={`Question ${i + 1}`}><Input maxLength={200} value={x.question} onChange={(e) => onChange({ ...b, items: b.items.map((y, j) => (j === i ? { ...y, question: e.target.value } : y)) })} /></Field>
              <Field label="Answer"><Textarea maxLength={2000} value={x.answer} onChange={(e) => onChange({ ...b, items: b.items.map((y, j) => (j === i ? { ...y, answer: e.target.value } : y)) })} /></Field>
              {b.items.length > 1 && <Button variant="ghost" className="text-danger" onClick={() => onChange({ ...b, items: b.items.filter((_, j) => j !== i) })}>Remove question</Button>}
            </div>
          ))}
          <Button variant="secondary" disabled={b.items.length >= 30} onClick={() => onChange({ ...b, items: [...b.items, { question: "", answer: "" }] })}>
            <Plus className="size-4" aria-hidden /> Add a question
          </Button>
        </div>
      );
    case "testimonial":
      return (
        <div className="space-y-3">
          <Field label="Quote"><Textarea maxLength={500} value={b.quote} onChange={(e) => onChange({ ...b, quote: e.target.value })} /></Field>
          <Field label="Who said it"><Input maxLength={80} value={b.author} onChange={(e) => onChange({ ...b, author: e.target.value })} /></Field>
        </div>
      );
  }
}

interface ContentRow {
  id: string;
  slug: string;
  title?: string;
  name?: string;
  status: string;
}

/** Pick catalogue items by searching their titles; chosen items keep their order. */
function ContentPicker({ type, ids, max, onChange }: { type: "packages" | "destinations" | "collections"; ids: string[]; max: number; onChange: (ids: string[]) => void }) {
  const [q, setQ] = useState("");
  const results = useQuery({ queryKey: ["content", type, q, "", 1], queryFn: () => api<{ items: ContentRow[] }>(`admin/content/${type}`, { query: { q: q || undefined, page: 1 } }) });
  const [known, setKnown] = useState<Record<string, string>>({});
  const name = (r: ContentRow) => r.title ?? r.name ?? r.slug;
  const label = (id: string) => known[id] ?? results.data?.items.find((r) => r.id === id)?.title ?? results.data?.items.find((r) => r.id === id)?.name ?? `${id.slice(0, 8)}...`;
  const add = (r: ContentRow) => {
    setKnown((k) => ({ ...k, [r.id]: name(r) }));
    onChange(max === 1 ? [r.id] : [...ids, r.id]);
  };
  return (
    <div className="space-y-2">
      {ids.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {ids.map((id) => (
            <li key={id} className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-3 py-1 text-sm">
              {label(id)}
              <button type="button" aria-label={`Remove ${label(id)}`} onClick={() => onChange(ids.filter((x) => x !== id))}>
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {ids.length < max || max === 1 ? (
        <>
          <Input aria-label={`Search ${type}`} placeholder={`Search ${type} by title`} value={q} onChange={(e) => setQ(e.target.value)} />
          <ul className="max-h-48 divide-y divide-border/70 overflow-auto rounded-xl border border-border text-sm">
            {(results.data?.items ?? [])
              .filter((r) => !ids.includes(r.id))
              .slice(0, 10)
              .map((r) => (
                <li key={r.id}>
                  <button type="button" className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-surface-2" onClick={() => add(r)}>
                    <span>{name(r)}</span>
                    {r.status !== "PUBLISHED" && <Badge tone="warning">{statusLabel(r.status)}</Badge>}
                  </button>
                </li>
              ))}
            {results.data && results.data.items.length === 0 && <li className="px-3 py-2 text-muted">Nothing found</li>}
          </ul>
        </>
      ) : (
        <p className="text-xs text-muted">At most {max}.</p>
      )}
    </div>
  );
}
