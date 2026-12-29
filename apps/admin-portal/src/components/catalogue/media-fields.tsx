"use client";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, ImagePlus, Link2, MapPin, Plus, Replace, Trash2, UploadCloud, X } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { Alert, Button, cx, Input, Textarea } from "@/components/ui/kit";
import { useGuardedEdit } from "@/hooks/use-guarded-edit";
import { blockedMediaLink, blockedPlaceName, blockedPlaceNote, captionError, mediaFileError, mediaLinkError, placeErrors } from "@/lib/admin-catalogue-validation";
import { api, errorText } from "@/lib/api";
import { parseList } from "@/lib/cms";
import { saveAlt, uploadAsset, type UploadPurpose } from "@/lib/upload";

interface MediaView {
  id: string;
  url: string;
  kind: "image" | "video";
  embed?: boolean;
  mime: string;
  alt?: string | null;
}

const IMAGE_TYPES = "image/jpeg,image/png,image/webp,image/avif";
const ALL_TYPES = `${IMAGE_TYPES},video/mp4,video/webm,video/quicktime`;

/** Files picked in this session are previewed straight from the browser until the server has processed them. */
const localPreviews = new Map<string, MediaView>();

/**
 * Uploads through the media pipeline: straight to storage with progress, then checked by the API (real file type,
 * size, virus scan). The browser's own copy is used as the preview until the next page load.
 */
async function uploadFile(file: File, purpose: UploadPurpose, onProgress: (pct: number) => void): Promise<string> {
  const asset = await uploadAsset(file, purpose, { onProgress });
  localPreviews.set(asset.assetId, { id: asset.assetId, url: URL.createObjectURL(file), kind: file.type.startsWith("video/") ? "video" : "image", mime: file.type, alt: asset.alt });
  return asset.assetId;
}

/**
 * The description of a photo for people who cannot see it (and for search engines). Saved on the photo itself, so it
 * follows the photo wherever it is used.
 */
function AltInput({ id, initial, label = "Describe this photo (alt text)", strict }: { id: string; initial?: string | null; label?: string; strict?: boolean }) {
  const [value, setValue] = useState(initial ?? "");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [touched, setTouched] = useState(false);
  const problem = strict ? captionError(value) : undefined;
  const save = async () => {
    setTouched(true);
    if (problem) return;
    if (value === (initial ?? "")) return;
    setState("saving");
    try {
      await saveAlt(id, value.trim());
      const cached = localPreviews.get(id);
      if (cached) localPreviews.set(id, { ...cached, alt: value.trim() });
      setState("saved");
    } catch {
      setState("error");
    }
  };
  return (
    <div className="space-y-1">
      <Input placeholder={label} aria-label={label} maxLength={200} value={value} aria-invalid={touched && !!problem} onChange={(e) => { setValue(e.target.value); setState("idle"); }} onBlur={() => void save()} />
      {touched && problem && <p className="text-[11px] text-danger">{problem}</p>}
      {state !== "idle" && <p className={cx("text-[11px]", state === "error" ? "text-danger" : "text-muted")}>{state === "saving" ? "Saving..." : state === "saved" ? "Description saved" : "Could not save the description"}</p>}
    </div>
  );
}

/** The customer site, which serves media stored as a path from its root. */
const STOREFRONT_URL = process.env.NEXT_PUBLIC_STOREFRONT_URL ?? "http://localhost:3000";

function usePreviews(ids: string[]) {
  const missing = ids.filter((i) => i && !localPreviews.has(i));
  const key = [...new Set(missing)].sort().join(",");
  const q = useQuery({
    queryKey: ["media-resolve", key],
    enabled: key !== "",
    staleTime: 5 * 60_000,
    queryFn: () => api<MediaView[]>("admin/media/resolve", { query: { ids: key } }),
  });
  const map = new Map<string, MediaView>(q.data?.map((m) => [m.id, m]) ?? []);
  return (id: string): MediaView | undefined => {
    const m = localPreviews.get(id) ?? map.get(id);
    // A file shipped with the customer site is stored as a path from its root, which would otherwise be
    // looked for on the admin portal's own host.
    return m && m.url.startsWith("/") ? { ...m, url: STOREFRONT_URL + m.url } : m;
  };
}

/** The address of one uploaded photo, for live previews that draw it themselves. Undefined while it loads or when there is none. */
export function useMediaUrl(id: string): string | undefined {
  const preview = usePreviews(id ? [id] : []);
  return id ? preview(id)?.url : undefined;
}

/** Decides photo or video from a pasted link. `undefined` means we cannot tell (a Drive file, say), so the editor must say. */
function guessKind(url: string): "image" | "video" | undefined {
  const u = url.trim().toLowerCase();
  if (/(youtube\.com|youtu\.be|vimeo\.com)/.test(u) || /\.(mp4|webm|mov)(\?|#|$)/.test(u)) return "video";
  if (/\.(jpe?g|png|webp|avif|gif)(\?|#|$)/.test(u)) return "image";
  return undefined;
}

function Preview({ m, className }: { m?: MediaView; className?: string }) {
  const base = cx("size-full bg-surface-2 object-cover", className);
  if (!m) return <div className={cx(base, "animate-pulse")} />;
  if (m.embed) return <iframe src={m.url} title="Video preview" className={cx(base, "bg-black")} allow="fullscreen" loading="lazy" />;
  if (m.kind === "video") return <video src={m.url} className={cx(base, "bg-black")} controls preload="metadata" />;
  // eslint-disable-next-line @next/next/no-img-element -- previews come straight from storage or a pasted link
  return <img src={m.url} alt="" className={base} />;
}

function useBusy() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error && !("problem" in e) ? e.message : errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

/**
 * The one way to add media: drag files in, browse for them, or paste a link
 * (Google Drive, YouTube, Vimeo or a direct URL). Calls `onAdded` with the new media ids.
 */
function AddMedia({ videos, multiple, compact, onAdded, purpose = "CATALOGUE", strict }: { videos: boolean; multiple?: boolean; compact?: boolean; onAdded: (ids: string[]) => void; purpose?: UploadPurpose; strict?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [linking, setLinking] = useState(false);
  const [url, setUrl] = useState("");
  const [kind, setKind] = useState<"image" | "video">("image");
  const up = useBusy();
  const guarded = useGuardedEdit();
  /** What was wrong with files that were turned away before they were sent, and with a link before it was added. */
  const [skipped, setSkipped] = useState<string[]>([]);
  const [linkIssue, setLinkIssue] = useState<string>();
  const [progress, setProgress] = useState<Array<{ name: string; pct: number }>>([]);
  const accepted = videos ? ALL_TYPES : IMAGE_TYPES;
  const guessed = guessKind(url);
  const needsKind = videos && url.trim() !== "" && guessed === undefined;

  const upload = (picked: File[]) => {
    let files = picked;
    if (strict) {
      // Type, size and empty files are judged here with the API's own limits, and each one that is turned away is named.
      const problems = picked.flatMap((f) => mediaFileError(f, videos) ?? []);
      setSkipped(problems);
      files = picked.filter((f) => !mediaFileError(f, videos));
      if (files.length === 0) return;
    }
    const ok = files.filter((f) => accepted.split(",").includes(f.type));
    if (ok.length === 0) return void up.run(async () => { throw new Error(videos ? "Choose a JPG, PNG, WebP or AVIF photo, or an MP4, WebM or MOV video." : "Choose a JPG, PNG, WebP or AVIF photo."); });
    const chosen = multiple ? ok : ok.slice(0, 1);
    setProgress(chosen.map((f) => ({ name: f.name, pct: 0 })));
    void up.run(async () => {
      const ids: string[] = [];
      try {
        for (const [i, f] of chosen.entries()) ids.push(await uploadFile(f, purpose, (pct) => setProgress((p) => p.map((x, n) => (n === i ? { ...x, pct } : x)))));
      } finally {
        setProgress([]);
        if (ids.length) onAdded(ids);
      }
    });
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    upload(Array.from(e.dataTransfer.files));
  };
  const submitLink = () => {
    setSkipped([]);
    if (strict) {
      const problem = mediaLinkError(url, { videos });
      setLinkIssue(problem);
      if (problem) return;
    }
    void addLink();
  };
  const addLink = () =>
    up.run(async () => {
      const m = await api<MediaView>("admin/media/link", { method: "POST", body: { url: url.trim(), kind: videos ? (guessed ?? kind) : "image" } });
      localPreviews.set(m.id, m);
      onAdded([m.id]);
      setUrl("");
      setLinking(false);
    });

  const note: ReactNode = videos ? "JPG, PNG, WebP, AVIF up to 12 MB · MP4, WebM, MOV up to 100 MB" : "JPG, PNG, WebP or AVIF up to 12 MB";

  return (
    <div className="space-y-2">
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
        className={cx("rounded-2xl border-2 border-dashed text-center transition", compact ? "p-4" : "p-6", drag ? "border-primary bg-primary-soft" : "border-border bg-surface-2/50 hover:border-primary/50")}
      >
        <UploadCloud className={cx("mx-auto text-primary", compact ? "size-6" : "size-8")} aria-hidden />
        <p className="mt-2 text-sm font-semibold text-foreground">{compact ? "Drop a file here" : multiple ? "Drag and drop photos or videos here" : "Drag and drop a photo here"}</p>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <Button type="button" variant="secondary" className="px-3 py-2" loading={up.busy && !linking} onClick={() => input.current?.click()}>
            <ImagePlus className="size-4" aria-hidden /> Browse files
          </Button>
          <Button type="button" variant="ghost" className="px-3 py-2" onClick={() => setLinking((v) => !v)} aria-expanded={linking}>
            <Link2 className="size-4" aria-hidden /> Paste a link
          </Button>
        </div>
        {!compact && <p className="mt-2 text-xs text-muted">{note}</p>}
        <input ref={input} type="file" hidden multiple={multiple} accept={accepted} onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; upload(files); }} />
      </div>

      {linking && (
        <div className="space-y-2 rounded-xl border border-border bg-surface p-3">
          <div className="flex gap-2">
            <Input
              autoFocus
              type="url"
              placeholder={videos ? "Google Drive, YouTube, Vimeo or image link" : "Google Drive or image link"}
              value={url}
              aria-invalid={!!linkIssue}
              onChange={(e) => {
                if (!strict) return setUrl(e.target.value);
                // A pasted link is taken as it is or refused: only the characters no link can hold are turned away.
                const next = guarded(e, url, blockedMediaLink);
                setUrl(next.value);
                setLinkIssue(next.error);
                setSkipped([]);
              }}
              onBlur={() => strict && url.trim() && setLinkIssue(mediaLinkError(url, { videos }))}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (url.trim()) submitLink(); } }}
            />
            <Button type="button" className="shrink-0" loading={up.busy} disabled={!url.trim()} onClick={() => submitLink()}>
              Add
            </Button>
          </div>
          {linkIssue && <p className="text-xs text-danger" role="alert">{linkIssue}</p>}
          {needsKind && (
            <div role="radiogroup" aria-label="What does this link show?" className="inline-flex rounded-lg border border-border p-0.5 text-sm">
              {(["image", "video"] as const).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={cx("rounded-md px-3 py-1 font-semibold transition", kind === k ? "bg-primary text-primary-fg" : "text-muted hover:text-foreground")}>
                  {k === "image" ? "Photo" : "Video"}
                </button>
              ))}
            </div>
          )}
          <p className="text-xs text-muted">Google Drive files must be shared as “Anyone with the link”.</p>
        </div>
      )}
      {progress.length > 0 && (
        <ul className="space-y-1.5" aria-label="Upload progress">
          {progress.map((p, i) => (
            <li key={i} className="text-xs">
              <span className="flex justify-between text-muted"><span className="truncate">{p.name}</span><span>{p.pct < 100 ? `${p.pct}%` : "Checking..."}</span></span>
              <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={p.pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Uploading ${p.name}`}>
                <span className="block h-full rounded-full bg-primary transition-all" style={{ width: `${p.pct}%` }} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {skipped.length > 0 && (
        <ul className="space-y-0.5 text-xs text-danger" role="alert" aria-label="Files not added">
          {skipped.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {up.error && <Alert>{up.error}</Alert>}
    </div>
  );
}

/** Small round control that floats over a thumbnail. */
function Chip({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className={cx("grid size-8 place-items-center rounded-full bg-surface/95 shadow-card backdrop-blur transition hover:bg-surface disabled:opacity-40", danger ? "text-danger" : "text-foreground")}>
      {children}
    </button>
  );
}

/** One cover: a photo, or for catalogue items a video (shown as a short silent loop on the website). */
export function ImageField({ value, onChange, purpose, strict }: { value: string; onChange: (id: string) => void; purpose?: UploadPurpose; strict?: boolean }) {
  const preview = usePreviews(value ? [value] : []);
  const videos = !purpose || purpose === "CATALOGUE";
  if (!value) return <AddMedia videos={videos} purpose={purpose} strict={strict} onAdded={(ids) => onChange(ids[0]!)} />;
  const m = preview(value);
  return (
    <div className="space-y-2">
      <div className="relative aspect-video w-full max-w-md overflow-hidden rounded-2xl border border-border">
        <Preview m={m} />
        <div className="absolute right-2 top-2 flex gap-1.5">
          <Chip label="Remove cover" danger onClick={() => onChange("")}>
            <Trash2 className="size-4" aria-hidden />
          </Chip>
        </div>
      </div>
      {m && m.kind === "image" && !m.embed && (
        <div className="max-w-md">
          <AltInput key={`${value}:${m.alt ?? ""}`} id={value} initial={m.alt} strict={strict} />
        </div>
      )}
      <details className="max-w-md">
        <summary className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-primary-ink hover:underline">
          <Replace className="size-4" aria-hidden /> {videos ? "Replace photo or video" : "Replace photo"}
        </summary>
        <div className="mt-2">
          <AddMedia videos={videos} compact purpose={purpose} strict={strict} onAdded={(ids) => onChange(ids[0]!)} />
        </div>
      </details>
    </div>
  );
}

/**
 * The list a media editor changes (the photos of a gallery, the places of a trip). A photo finishes uploading seconds
 * after it was chosen, and by then the list may have changed: other photos added, a caption typed, a place deleted.
 * So every change is made to the LATEST list, never to the copy that was on screen when the upload began.
 */
function useLatestList<T>(value: string, onChange: (json: string) => void) {
  const items = parseList<T>(value);
  const latest = useRef<T[]>(items);
  useEffect(() => {
    latest.current = items;
  });
  /** Replaces the list; the next change, even one made before the screen updates, builds on this one. */
  const commit = (next: T[]) => {
    latest.current = next;
    onChange(JSON.stringify(next));
  };
  return { items, latest, commit };
}

interface GalleryItem {
  mediaId: string;
  caption?: string;
}

/** Many photos and videos, each with an optional caption. */
export function GalleryField({ value, onChange, purpose, videos = true, strict }: { value: string; onChange: (json: string) => void; purpose?: UploadPurpose; videos?: boolean; strict?: boolean }) {
  const { items, latest, commit } = useLatestList<GalleryItem>(value, onChange);
  const guarded = useGuardedEdit();
  const [touched, setTouched] = useState<string[]>([]);
  const preview = usePreviews(items.map((i) => i.mediaId));
  // Each change names the photo by its id and is made to the latest list, so a slow upload cannot undo it.
  const move = (mediaId: string, d: number) => {
    const next = [...latest.current];
    const i = next.findIndex((x) => x.mediaId === mediaId);
    const j = i + d;
    if (i < 0 || j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    commit(next);
  };
  const remove = (mediaId: string) => commit(latest.current.filter((x) => x.mediaId !== mediaId));
  const setCaption = (mediaId: string, caption: string) => commit(latest.current.map((x) => (x.mediaId === mediaId ? { ...x, caption } : x)));
  const add = (ids: string[]) => commit([...latest.current, ...ids.filter((id) => !latest.current.some((x) => x.mediaId === id)).map((mediaId) => ({ mediaId }))]);
  return (
    <div className="space-y-4">
      {items.length > 0 && (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((it, i) => (
            <li key={it.mediaId} className="overflow-hidden rounded-2xl border border-border bg-surface">
              <div className="relative aspect-video">
                <Preview m={preview(it.mediaId)} />
                <span className="absolute left-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-xs font-semibold text-white">{i + 1}</span>
                <div className="absolute right-2 top-2 flex gap-1.5">
                  <Chip label="Move earlier" disabled={i === 0} onClick={() => move(it.mediaId, -1)}>
                    <ArrowLeft className="size-4" aria-hidden />
                  </Chip>
                  <Chip label="Move later" disabled={i === items.length - 1} onClick={() => move(it.mediaId, 1)}>
                    <ArrowRight className="size-4" aria-hidden />
                  </Chip>
                  <Chip label="Remove" danger onClick={() => remove(it.mediaId)}>
                    <Trash2 className="size-4" aria-hidden />
                  </Chip>
                </div>
              </div>
              <div className="space-y-2 p-2.5">
                <Input
                  placeholder="Add a caption (optional)"
                  maxLength={strict ? undefined : 200}
                  aria-label={`Caption for item ${i + 1}`}
                  aria-invalid={strict && touched.includes(it.mediaId) && !!captionError(it.caption ?? "")}
                  value={it.caption ?? ""}
                  onChange={(e) => {
                    // A caption is prose, so only its length is held to: a longer paste is refused, not cut short.
                    const next = strict ? guarded(e, it.caption ?? "", (t) => (t.length > 200 ? "Use 200 characters or fewer." : undefined)) : { value: e.target.value };
                    setCaption(it.mediaId, next.value);
                  }}
                  onBlur={() => strict && setTouched((t) => [...new Set([...t, it.mediaId])])}
                />
                {strict && touched.includes(it.mediaId) && captionError(it.caption ?? "") && <p className="text-[11px] text-danger">{captionError(it.caption ?? "")}</p>}
                {(() => {
                  const m = preview(it.mediaId);
                  return m && m.kind === "image" && !m.embed ? <AltInput key={`${it.mediaId}:${m.alt ?? ""}`} id={it.mediaId} initial={m.alt} label={`Describe photo ${i + 1} (alt text)`} strict={strict} /> : null;
                })()}
              </div>
            </li>
          ))}
        </ul>
      )}
      <AddMedia videos={videos} multiple compact={items.length > 0} purpose={purpose} strict={strict} onAdded={add} />
    </div>
  );
}

interface Highlight {
  name: string;
  description?: string;
  mediaId?: string;
}

/** One place. Its changes are patches (just the fields that changed), applied to the latest list by the place's own id. */
function HighlightRow({ n, h, onPatch, onRemove, strict, showErrors }: { n: number; h: Highlight; onPatch: (patch: Partial<Highlight>) => void; onRemove: () => void; strict?: boolean; showErrors?: boolean }) {
  const preview = usePreviews(h.mediaId ? [h.mediaId] : []);
  const guarded = useGuardedEdit();
  const [touched, setTouched] = useState({ name: false, description: false });
  const found = strict ? placeErrors(h) : {};
  const nameProblem = (touched.name || showErrors) && !!found.name ? found.name : undefined;
  const noteProblem = (touched.description || showErrors) && !!found.description ? found.description : undefined;
  return (
    <li className="rounded-2xl border border-border bg-surface p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="inline-flex items-center gap-2 text-sm font-bold">
          <span className="grid size-6 place-items-center rounded-full bg-primary-soft text-xs text-primary-ink">{n}</span>
          <MapPin className="size-4 text-primary" aria-hidden /> Place {n}
        </span>
        <Button type="button" variant="ghost" className="px-2.5 py-1.5 text-danger" onClick={onRemove}>
          <Trash2 className="size-4" aria-hidden /> Delete
        </Button>
      </div>
      <div className="grid gap-4 md:grid-cols-[1fr_16rem]">
        <div className="space-y-3">
          <Input
            placeholder="Place name, e.g. Eiffel Tower"
            maxLength={strict ? undefined : 120}
            aria-label={`Name of place ${n}`}
            aria-invalid={!!nameProblem}
            value={h.name}
            onChange={(e) => onPatch({ name: strict ? guarded(e, h.name, blockedPlaceName).value : e.target.value })}
            onBlur={() => strict && setTouched((t) => ({ ...t, name: true }))}
          />
          {nameProblem && <p className="text-xs text-danger" role="alert">{nameProblem}</p>}
          <Textarea
            placeholder="What guests will see or do here"
            maxLength={strict ? undefined : 600}
            aria-label={`About place ${n}`}
            aria-invalid={!!noteProblem}
            className="min-h-24"
            value={h.description ?? ""}
            onChange={(e) => onPatch({ description: strict ? guarded(e, h.description ?? "", blockedPlaceNote).value : e.target.value })}
            onBlur={() => strict && setTouched((t) => ({ ...t, description: true }))}
          />
          {noteProblem && <p className="text-xs text-danger" role="alert">{noteProblem}</p>}
        </div>
        {h.mediaId ? (
          <div className="space-y-2">
            <div className="relative aspect-video overflow-hidden rounded-xl border border-border md:aspect-auto md:min-h-32">
              <Preview m={preview(h.mediaId)} />
              <div className="absolute right-2 top-2">
                <Chip label="Remove photo" danger onClick={() => onPatch({ mediaId: undefined })}>
                  <X className="size-4" aria-hidden />
                </Chip>
              </div>
            </div>
            <AltInput key={`${h.mediaId}:${preview(h.mediaId)?.alt ?? ""}`} id={h.mediaId} initial={preview(h.mediaId)?.alt} label={`Describe the photo of place ${n}`} strict={strict} />
          </div>
        ) : (
          <AddMedia videos compact strict={strict} onAdded={(ids) => onPatch({ mediaId: ids[0] })} />
        )}
      </div>
    </li>
  );
}

let placeCount = 0;
const newPlaceId = () => `place-${++placeCount}`;

/**
 * The places a trip covers: name, short note, optional photo. Each place has an id of its own (kept in the editor, not
 * saved) so a photo that finishes uploading lands on the place it was chosen for, even if places were added, deleted
 * or edited in the meantime. A place deleted before its photo arrives simply discards it.
 */
export function HighlightsField({ value, onChange, strict, showErrors }: { value: string; onChange: (json: string) => void; strict?: boolean; showErrors?: boolean }) {
  const { items, latest, commit } = useLatestList<Highlight>(value, onChange);
  const [ids, setIds] = useState<string[]>(() => items.map(newPlaceId));
  const liveIds = useRef(ids);
  useEffect(() => {
    liveIds.current = ids;
  });
  /** One id per place in the latest list (a list that changed from outside gets stand-in ids). */
  const idsNow = () => latest.current.map((_, i) => liveIds.current[i] ?? `row-${i}`);
  const setBoth = (next: Highlight[], nextIds: string[]) => {
    liveIds.current = nextIds;
    setIds(nextIds);
    commit(next);
  };
  const patch = (id: string, changes: Partial<Highlight>) => {
    const at = idsNow().indexOf(id);
    if (at >= 0) commit(latest.current.map((x, n) => (n === at ? { ...x, ...changes } : x)));
  };
  const remove = (id: string) => {
    const now = idsNow();
    const at = now.indexOf(id);
    if (at >= 0) setBoth(latest.current.filter((_, n) => n !== at), now.filter((_, n) => n !== at));
  };
  const rowIds = items.map((_, i) => ids[i] ?? `row-${i}`);
  return (
    <div className="space-y-3">
      {items.length > 0 && (
        <ul className="space-y-3">
          {items.map((h, i) => (
            <HighlightRow key={rowIds[i]} n={i + 1} h={h} strict={strict} showErrors={showErrors} onPatch={(changes) => patch(rowIds[i]!, changes)} onRemove={() => remove(rowIds[i]!)} />
          ))}
        </ul>
      )}
      <Button type="button" variant="secondary" onClick={() => setBoth([...latest.current, { name: "" }], [...idsNow(), newPlaceId()])}>
        <Plus className="size-4" aria-hidden /> Add a place
      </Button>
    </div>
  );
}
