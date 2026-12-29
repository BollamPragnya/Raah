"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Button, Card, Field, Input, Textarea } from "@/components/ui/kit";
import { api, ApiError, apiUpload, errorText } from "@/lib/api";

const LIMITS = {
  PHOTO: { max: 5 * 1024 * 1024, types: ["image/jpeg", "image/png", "image/webp"], label: "photo" },
  REEL: { max: 30 * 1024 * 1024, types: ["video/mp4", "video/webm"], label: "reel" },
} as const;

interface MediaRow {
  id: string;
  kind: "PHOTO" | "REEL";
  status: "PENDING" | "APPROVED" | "REJECTED";
  caption: string | null;
  reviewNote: string | null;
}

const MEDIA_WORDS: Record<string, string> = { PENDING: "Waiting for approval", APPROVED: "Live", REJECTED: "Not approved" };

/** Photos and short reels for a review. Our team approves them before anyone else sees them. */
function MediaUpload({ reviewId }: { reviewId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["review-media", reviewId], queryFn: () => api<MediaRow[]>(`reviews/${reviewId}/media`) });
  const [problem, setProblem] = useState<string>();
  const upload = useMutation({
    mutationFn: async ({ file, kind }: { file: File; kind: "PHOTO" | "REEL" }) => {
      const lim = LIMITS[kind];
      if (!(lim.types as readonly string[]).includes(file.type)) throw new Error(kind === "REEL" ? "Reels must be MP4 or WebM video." : "Photos must be JPEG, PNG or WebP.");
      if (file.size > lim.max) throw new Error(`That ${lim.label} is larger than ${lim.max / 1024 / 1024} MB.`);
      return apiUpload(`reviews/${reviewId}/media`, file, { kind });
    },
    onSuccess: () => {
      setProblem(undefined);
      qc.invalidateQueries({ queryKey: ["review-media", reviewId] });
    },
    onError: (e) => setProblem(e instanceof Error && !(e instanceof ApiError) ? e.message : errorText(e)),
  });
  const remove = useMutation({ mutationFn: (id: string) => api(`reviews/media/${id}`, { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["review-media", reviewId] }) });
  const pick = (kind: "PHOTO" | "REEL") => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) upload.mutate({ file, kind });
  };
  const full = (q.data?.filter((m) => m.status !== "REJECTED").length ?? 0) >= 3;
  const btn = "inline-flex cursor-pointer items-center rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold hover:border-primary/40 hover:bg-primary-soft";

  return (
    <div className="space-y-3 border-t border-border pt-3">
      <h4 className="text-sm font-semibold">Add photos or a short reel <span className="font-normal text-muted">(optional, up to 3)</span></h4>
      <div className="flex flex-wrap gap-2">
        <label className={btn + (full || upload.isPending ? " pointer-events-none opacity-50" : "")}>
          Add a photo
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={full || upload.isPending} onChange={pick("PHOTO")} />
        </label>
        <label className={btn + (full || upload.isPending ? " pointer-events-none opacity-50" : "")}>
          Add a reel
          <input type="file" accept="video/mp4,video/webm" className="sr-only" disabled={full || upload.isPending} onChange={pick("REEL")} />
        </label>
      </div>
      <p className="text-xs text-muted">Photos up to 5 MB, reels up to 30 MB (MP4 or WebM). We check each one before it is shown.</p>
      {upload.isPending && <p className="text-sm text-muted">Uploading...</p>}
      {problem && <Alert>{problem}</Alert>}
      {q.data && q.data.length > 0 && (
        <ul className="space-y-1.5 text-sm">
          {q.data.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{m.kind === "REEL" ? "Reel" : "Photo"}</span>
              <span className={m.status === "REJECTED" ? "text-danger" : m.status === "APPROVED" ? "text-success" : "text-muted"}>{MEDIA_WORDS[m.status]}</span>
              {m.status === "REJECTED" && m.reviewNote && <span className="text-xs text-muted">({m.reviewNote})</span>}
              <button type="button" className="ml-auto text-xs font-semibold text-danger hover:underline" onClick={() => remove.mutate(m.id)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Shown on a completed trip. One review per trip; the API enforces eligibility. */
export function ReviewForm({ productType, productId, title }: { productType: "PACKAGE" | "EXPERIENCE" | "CRUISE"; productId: string; title: string }) {
  const [rating, setRating] = useState(0);
  const [heading, setHeading] = useState("");
  const [body, setBody] = useState("");
  const send = useMutation({ mutationFn: () => api<{ id: string }>("reviews", { method: "POST", body: { productType, productId, rating, title: heading.trim() || undefined, body: body.trim() || undefined } }) });

  if (send.isSuccess) {
    return (
      <Card className="space-y-3 p-4">
        <Alert tone="success">Thank you for reviewing {title}. Your review will help other travellers.</Alert>
        <MediaUpload reviewId={send.data.id} />
      </Card>
    );
  }

  return (
    <Card className="space-y-3 p-4">
      <h3 className="font-semibold">How was {title}?</h3>
      <div role="radiogroup" aria-label="Rating" className="flex gap-1 text-2xl">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => setRating(n)} className={n <= rating ? "text-warning" : "text-border hover:text-warning/60"}>
            ★
          </button>
        ))}
      </div>
      <Field label="Headline (optional)">
        <Input value={heading} onChange={(e) => setHeading(e.target.value)} maxLength={120} />
      </Field>
      <Field label="Your review (optional)">
        <Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={3000} />
      </Field>
      {send.error && <Alert>{send.error instanceof ApiError && send.error.code === "REV_NOT_ELIGIBLE" ? "You can review a trip once it is completed." : errorText(send.error)}</Alert>}
      <Button loading={send.isPending} disabled={rating === 0} onClick={() => send.mutate()}>
        Submit review
      </Button>
    </Card>
  );
}
