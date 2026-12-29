"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Empty, Select, Skeleton } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { dateTime, statusLabel } from "@/lib/format";
import { promptDialog } from "@/components/ui/confirm";

interface Review {
  id: string;
  productType: string;
  productId: string;
  bookingId: string;
  rating: number;
  title: string | null;
  body: string | null;
  status: "PUBLISHED" | "REJECTED" | string;
  createdAt: string;
}

interface MediaItem {
  id: string;
  kind: "REEL" | "PHOTO";
  caption: string | null;
  mime: string;
  previewUrl: string;
  createdAt: string;
  review: { rating: number; title: string | null; body: string | null } | null;
}

/** Photos and reels travellers attach to reviews. Nothing is shown publicly until approved here. */
function MediaQueue() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["review-media"], queryFn: () => api<MediaItem[]>("admin/reviews/media") });
  const decide = useMutation({
    mutationFn: (v: { id: string; verdict: "APPROVED" | "REJECTED"; note?: string }) => api(`admin/reviews/media/${v.id}/decide`, { method: "POST", body: { verdict: v.verdict, note: v.note } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["review-media"] }),
  });
  return (
    <section className="mb-8 space-y-3">
      <h2 className="font-semibold">Photos and reels waiting for approval{q.data?.length ? ` (${q.data.length})` : ""}</h2>
      {decide.error && <Alert>{errorText(decide.error)}</Alert>}
      {q.isLoading ? (
        <Skeleton className="h-32" />
      ) : q.error ? (
        <Alert>{errorText(q.error)}</Alert>
      ) : !q.data?.length ? (
        <Empty title="Nothing waiting" />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {q.data.map((m) => (
            <li key={m.id}>
              <Card className="space-y-3 overflow-hidden p-3">
                {m.kind === "REEL" ? (
                  <video src={m.previewUrl} controls preload="metadata" className="aspect-video w-full rounded-xl bg-foreground/5" />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.previewUrl} alt={m.caption ?? "Traveller photo"} className="aspect-video w-full rounded-xl object-cover" />
                )}
                <div className="space-y-1 px-1 text-sm">
                  <p className="flex items-center gap-2">
                    <Badge tone={m.kind === "REEL" ? "info" : "neutral"}>{m.kind === "REEL" ? "Reel" : "Photo"}</Badge>
                    {m.review && <span className="text-warning" aria-label={`${m.review.rating} stars`}>{"★".repeat(m.review.rating)}</span>}
                    <span className="text-muted">{dateTime(m.createdAt)}</span>
                  </p>
                  {m.caption && <p className="font-medium">{m.caption}</p>}
                  {m.review?.body && <p className="line-clamp-3 text-muted">{m.review.body}</p>}
                </div>
                <div className="flex gap-2">
                  <Button loading={decide.isPending && decide.variables?.id === m.id && decide.variables.verdict === "APPROVED"} onClick={() => decide.mutate({ id: m.id, verdict: "APPROVED" })}>Approve</Button>
                  <Button variant="ghost" className="text-danger" onClick={async () => { const n = (await promptDialog("Why is this not approved? The traveller sees this.")); if (n?.trim()) decide.mutate({ id: m.id, verdict: "REJECTED", note: n.trim() }); }}>Reject</Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function ReviewsPage() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<"ALL" | "PUBLISHED" | "REJECTED">("ALL");
  const q = useQuery({ queryKey: ["admin-reviews"], queryFn: () => api<Review[]>("admin/reviews") });
  const moderate = useMutation({
    mutationFn: (v: { id: string; status: "PUBLISHED" | "REJECTED" }) => api(`admin/reviews/${v.id}/status`, { method: "PUT", body: { status: v.status } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-reviews"] }),
  });
  const rows = (q.data ?? []).filter((r) => filter === "ALL" || r.status === filter);

  return (
    <div>
      <PageHeader title="Reviews">
        <Select aria-label="Filter" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="ALL">All</option>
          <option value="PUBLISHED">Published</option>
          <option value="REJECTED">Rejected</option>
        </Select>
      </PageHeader>
      <MediaQueue />
      <p className="-mt-3 mb-4 text-sm text-muted">Only customers who completed the trip can review it. Rejecting a review also takes its stars out of the average.</p>
      {moderate.error && <div className="mb-4"><Alert>{errorText(moderate.error)}</Alert></div>}
      {q.isLoading ? (
        <Skeleton className="h-40" />
      ) : q.error ? (
        <Alert>{errorText(q.error)}</Alert>
      ) : rows.length === 0 ? (
        <Empty title="No reviews" />
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id}>
              <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1 text-sm">
                  <p className="flex items-center gap-2">
                    <span className="text-warning" aria-label={`${r.rating} stars`}>
                      {"★".repeat(r.rating)}
                    </span>
                    <Badge>{statusLabel(r.productType)}</Badge>
                    <Badge tone={r.status === "PUBLISHED" ? "success" : "danger"}>{statusLabel(r.status)}</Badge>
                    <span className="text-muted">{dateTime(r.createdAt)}</span>
                  </p>
                  {r.title && <p className="font-semibold">{r.title}</p>}
                  {r.body && <p className="whitespace-pre-line">{r.body}</p>}
                </div>
                <div className="flex shrink-0 gap-2">
                  {r.status !== "PUBLISHED" && (
                    <Button variant="secondary" loading={moderate.isPending && moderate.variables?.id === r.id} onClick={() => moderate.mutate({ id: r.id, status: "PUBLISHED" })}>
                      Publish
                    </Button>
                  )}
                  {r.status !== "REJECTED" && (
                    <Button variant="ghost" className="text-danger" loading={moderate.isPending && moderate.variables?.id === r.id} onClick={() => moderate.mutate({ id: r.id, status: "REJECTED" })}>
                      Reject
                    </Button>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
