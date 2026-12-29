"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Button, Card, Field, Input, Skeleton, Textarea } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";

interface Day {
  dayNumber: number;
  title: string;
  description: string;
}

interface PublicPackage {
  days: Array<{ dayNumber: number; title: string; description: string | null }>;
}

type DayedType = "packages" | "events";

/**
 * Day-by-day itinerary. Saving replaces the whole list. An unpublished package's days cannot be read back
 * (only the live storefront endpoint returns them), so a draft opens empty and says so.
 */
export function Itinerary({ packageId, slug, published, kind = "packages" }: { packageId: string; slug: string; published: boolean; kind?: DayedType }) {
  // An event's days are readable from the admin API even as a draft; a package's only from the live storefront.
  const readable = kind === "events" || published;
  const loaded = useQuery({
    queryKey: ["itinerary", kind, slug, packageId],
    enabled: readable,
    queryFn: () => (kind === "events" ? api<Array<{ dayNumber: number; title: string; description: string | null }>>(`admin/events/${packageId}/days`).then((days) => ({ days })) : api<PublicPackage>(`packages/${slug}`)),
  });
  const initial: Day[] | undefined = readable ? loaded.data?.days.map((d) => ({ dayNumber: d.dayNumber, title: d.title, description: d.description ?? "" })) : [];
  const [days, setDays] = useState<Day[] | undefined>();
  const current = days ?? initial;

  const save = useMutation({
    mutationFn: () => api(`admin/${kind}/${packageId}/days`, { method: "PUT", body: { days: (current ?? []).map((d, i) => ({ dayNumber: i + 1, title: d.title.trim(), description: d.description.trim() || undefined })) } }),
  });

  if (readable && loaded.isLoading) return <Skeleton className="h-24" />;
  const list = current ?? [];
  const edit = (i: number, patch: Partial<Day>) => setDays(list.map((d, n) => (n === i ? { ...d, ...patch } : d)));

  return (
    <Card className="space-y-4 p-5">
      <h2 className="font-semibold">Itinerary</h2>
      {!readable && <Alert tone="warning">This package is not published, so its saved itinerary cannot be shown here. Saving replaces whatever days exist.</Alert>}
      <ol className="space-y-3">
        {list.map((d, i) => (
          <li key={i} className="space-y-2 rounded-lg border border-border p-3">
            <div className="flex items-end gap-3">
              <span className="pb-2 text-sm font-semibold text-primary">Day {i + 1}</span>
              <div className="flex-1">
                <Field label="Title">
                  <Input value={d.title} onChange={(e) => edit(i, { title: e.target.value })} maxLength={160} />
                </Field>
              </div>
              <Button variant="ghost" className="text-danger" onClick={() => setDays(list.filter((_, n) => n !== i))}>
                Remove
              </Button>
            </div>
            <Field label="What happens">
              <Textarea value={d.description} onChange={(e) => edit(i, { description: e.target.value })} maxLength={4000} className="min-h-16" />
            </Field>
          </li>
        ))}
      </ol>
      <div className="flex gap-3">
        <Button variant="secondary" onClick={() => setDays([...list, { dayNumber: list.length + 1, title: "", description: "" }])}>
          Add a day
        </Button>
        <Button loading={save.isPending} disabled={list.some((d) => !d.title.trim())} onClick={() => save.mutate()}>
          Save itinerary
        </Button>
      </div>
      {save.error && <Alert>{errorText(save.error)}</Alert>}
      {save.isSuccess && <Alert tone="success">Itinerary saved. It goes live when you publish the {kind === "events" ? "event" : "package"}.</Alert>}
    </Card>
  );
}
