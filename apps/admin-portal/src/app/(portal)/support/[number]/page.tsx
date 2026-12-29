"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { use, useState } from "react";
import { PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Select, Skeleton, TICKET_TONE, Textarea, BackLink } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { dateTime, statusLabel } from "@/lib/format";

interface Ticket {
  number: string;
  subject: string;
  status: string;
  priority: string;
  sla?: { dueAt: string; state: string };
  messages: Array<{ id: string; from: string; body: string; internal: boolean; at: string }>;
}
interface Canned {
  id: string;
  title: string;
  body: string;
}

export default function TicketPage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = use(params);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["ticket", number], queryFn: () => api<Ticket>(`support/tickets/${number}`), refetchInterval: 20_000 });
  const canned = useQuery({ queryKey: ["canned"], queryFn: () => api<Canned[]>("ops/support/canned-replies") });
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["ticket", number] });

  const reply = useMutation({
    mutationFn: () => api(`support/tickets/${number}/messages`, { method: "POST", body: { body, internal } }),
    onSuccess: () => {
      setBody("");
      refresh();
    },
  });
  const setStatus = useMutation({ mutationFn: (status: string) => api(`ops/support/tickets/${number}/status`, { method: "PUT", body: { status } }), onSuccess: refresh });
  const claim = useMutation({ mutationFn: () => api(`ops/support/tickets/${number}/assignee`, { method: "PUT", body: {} }), onSuccess: refresh });

  if (q.isLoading) return <Skeleton className="h-64" />;
  const t = q.data;
  if (!t) return <Alert>{errorText(q.error)}</Alert>;

  return (
    <div className="space-y-6">
      <BackLink href="/support">Queue</BackLink>
      <PageHeader title={t.subject}>
        <Badge tone={TICKET_TONE[t.status] ?? "neutral"}>{statusLabel(t.status)}</Badge>
        <Button variant="secondary" loading={claim.isPending} onClick={() => claim.mutate()}>
          Assign to me
        </Button>
        <Select aria-label="Change status" value={t.status} onChange={(e) => setStatus.mutate(e.target.value)}>
          {["OPEN", "PENDING", "RESOLVED", "CLOSED"].map((s) => (
            <option key={s} value={s}>
              {statusLabel(s)}
            </option>
          ))}
        </Select>
      </PageHeader>
      {(setStatus.error || claim.error) && <Alert>{errorText(setStatus.error ?? claim.error)}</Alert>}
      <p className="-mt-3 text-sm text-muted">
        {t.number} · {statusLabel(t.priority)} priority{t.sla ? ` · first response due ${dateTime(t.sla.dueAt)}` : ""}
      </p>

      <ul className="space-y-3">
        {t.messages.map((m) => (
          <li key={m.id} className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${m.internal ? "border border-dashed border-warning bg-warning/10" : m.from === "CUSTOMER" ? "bg-surface-2" : "ml-auto bg-primary text-primary-fg"}`}>
            <p className="mb-1 text-xs font-semibold opacity-70">
              {m.internal ? "Internal note" : statusLabel(m.from)} · {dateTime(m.at)}
            </p>
            <p className="whitespace-pre-line">{m.body}</p>
          </li>
        ))}
      </ul>

      <Card className="space-y-3 p-5">
        {(canned.data?.length ?? 0) > 0 && (
          <Select aria-label="Insert a canned reply" value="" onChange={(e) => setBody(canned.data!.find((c) => c.id === e.target.value)?.body ?? body)}>
            <option value="">Insert a canned reply...</option>
            {canned.data!.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </Select>
        )}
        <Textarea aria-label="Reply" value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} className="min-h-32" />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Internal note (the customer will not see it)
        </label>
        {reply.error && <Alert>{errorText(reply.error)}</Alert>}
        <Button loading={reply.isPending} disabled={!body.trim()} onClick={() => reply.mutate()}>
          {internal ? "Add note" : "Send reply"}
        </Button>
      </Card>
    </div>
  );
}
