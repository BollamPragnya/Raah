"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Button, Card, Field, Input, Skeleton } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";

interface Seats {
  total: number | null;
  sold: number;
  held: number;
  available: number | null;
  status: string | null;
}

/**
 * How many places the event has. Unlike the rest of the editor this is live stock, not draft content: a change
 * takes effect at once and is never part of publishing, so it keeps its own save.
 */
export function EventSeats({ eventId }: { eventId: string }) {
  const qc = useQueryClient();
  const key = ["event-seats", eventId];
  const seats = useQuery({ queryKey: key, queryFn: () => api<Seats>(`admin/events/${eventId}/seats`) });
  const [total, setTotal] = useState("");
  const save = useMutation({
    mutationFn: () => api<Seats>(`admin/events/${eventId}/seats`, { method: "PUT", body: { total: Number(total) } }),
    onSuccess: (s) => {
      qc.setQueryData(key, s);
      setTotal("");
    },
  });

  if (seats.isLoading) return <Skeleton className="h-28" />;
  const s = seats.data;
  const unlimited = !s || s.total === null;

  return (
    <Card className="space-y-4 p-5">
      <div>
        <h2 className="font-semibold">Places</h2>
        <p className="text-sm text-muted">
          How many people can book. Saved straight away, not with the draft. Once this is set the website counts down for
          real and stops selling at zero, so the urgency line is no longer guesswork.
        </p>
      </div>

      {unlimited ? (
        <Alert tone="warning">No limit set: this event can be booked by any number of people. Set the places to protect yourself from overselling.</Alert>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Total", s!.total],
            ["Booked", s!.sold],
            ["In checkout", s!.held],
            ["Left", s!.available],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-xl border border-border bg-surface-2/50 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
              <p className="text-2xl font-extrabold tracking-tight">{Number(value).toLocaleString("en-IN")}</p>
            </div>
          ))}
        </div>
      )}

      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label={unlimited ? "Set the number of places" : "Change the total"}>
          <Input type="number" min={0} step={1} value={total} placeholder={unlimited ? "e.g. 40" : String(s!.total)} onChange={(e) => setTotal(e.target.value)} className="w-40" />
        </Field>
        <Button type="submit" variant="secondary" loading={save.isPending} disabled={total.trim() === ""}>
          Save places
        </Button>
      </form>

      {save.error && <Alert>{errorText(save.error)}</Alert>}
      {save.isSuccess && <Alert tone="success">Places saved.</Alert>}
      {!unlimited && s!.sold + s!.held > 0 && (
        <p className="text-xs text-muted">You cannot set the total below the {(s!.sold + s!.held).toLocaleString("en-IN")} place(s) already taken.</p>
      )}
    </Card>
  );
}
