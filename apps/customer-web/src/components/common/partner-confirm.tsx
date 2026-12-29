"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Button, Card, Field, Input, Loading, Textarea } from "@/components/ui/kit";
import { api, ApiError, errorText } from "@/lib/api";
import { dateTime, statusLabel } from "@/lib/format";
import { confirmDialog } from "@/components/ui/confirm";

interface View {
  status: string;
  summary: Record<string, unknown>;
  respondedAt: string | null;
}

const label = (k: string) => k.replace(/([A-Z])/g, " $1").replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/**
 * For hotels and activity providers: confirm, decline or block dates from the link we send them.
 * No account needed; the signed link is the credential and works once.
 */
export function PartnerConfirm({ token }: { token: string }) {
  const q = useQuery({ queryKey: ["partner-link", token], queryFn: () => api<View>(`partner-links/${token}`), retry: false });
  const [note, setNote] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [blocking, setBlocking] = useState(false);
  const respond = useMutation({
    mutationFn: (action: "CONFIRM" | "DECLINE" | "BLOCK_DATES") => api<{ status: string }>(`partner-links/${token}/respond`, { method: "POST", body: { action, note: note.trim() || undefined, blockFrom: from || undefined, blockTo: to || undefined } }),
    onSuccess: () => q.refetch(),
  });

  if (q.isLoading) return <Loading className="h-64" />;
  if (q.error || !q.data) return <Alert>{q.error instanceof ApiError && q.error.status === 410 ? "This link has expired or was already used." : errorText(q.error)}</Alert>;
  const d = q.data;
  const answered = d.status !== "PENDING" && d.status !== "ESCALATED";

  return (
    <Card className="space-y-4 p-6">
      <h1 className="text-2xl font-bold">Booking confirmation request</h1>
      <dl className="space-y-1 text-sm">
        {Object.entries(d.summary)
          .filter(([, v]) => v !== null && v !== "" && typeof v !== "object")
          .map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 border-b border-border/60 py-1">
              <dt className="text-muted">{label(k)}</dt>
              <dd className="text-right font-medium">{String(v)}</dd>
            </div>
          ))}
      </dl>
      {answered ? (
        <Alert tone={d.status === "CONFIRMED" ? "success" : "info"}>
          Thank you. You responded: {statusLabel(d.status)}
          {d.respondedAt ? ` on ${dateTime(d.respondedAt)}` : ""}.
        </Alert>
      ) : (
        <>
          <Field label="Note for our team (optional)">
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
          </Field>
          {blocking && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Cannot host from">
                <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </Field>
              <Field label="Until">
                <Input type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} />
              </Field>
            </div>
          )}
          {respond.error && <Alert>{errorText(respond.error)}</Alert>}
          <div className="flex flex-wrap gap-3">
            <Button loading={respond.isPending && respond.variables === "CONFIRM"} onClick={() => respond.mutate("CONFIRM")}>
              Confirm
            </Button>
            <Button variant="danger" loading={respond.isPending && respond.variables === "DECLINE"} disabled={note.trim().length < 3} title={note.trim().length < 3 ? "Add a reason in the note first" : undefined} onClick={async () => (await confirmDialog("Decline this booking?")) && respond.mutate("DECLINE")}>
              Decline
            </Button>
            {blocking ? (
              <Button variant="secondary" disabled={!from || !to} loading={respond.isPending && respond.variables === "BLOCK_DATES"} onClick={() => respond.mutate("BLOCK_DATES")}>
                Send blocked dates
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => setBlocking(true)}>
                I cannot host on these dates
              </Button>
            )}
          </div>
        </>
      )}
    </Card>
  );
}
