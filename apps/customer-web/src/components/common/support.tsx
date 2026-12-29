"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Badge, Button, Card, Empty, Field, Input, Loading, Textarea, BackLink } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { dateTime, statusLabel } from "@/lib/format";

interface TicketRow {
  number: string;
  subject: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}
interface Ticket {
  number: string;
  subject: string;
  status: string;
  messages: Array<{ id: string; from: string; body: string; at: string }>;
}

function Thread({ number, onBack }: { number: string; onBack: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["ticket", number], queryFn: () => api<Ticket>(`support/tickets/${number}`), refetchInterval: 15_000 });
  const [body, setBody] = useState("");
  const reply = useMutation({
    mutationFn: () => api(`support/tickets/${number}/messages`, { method: "POST", body: { body } }),
    onSuccess: () => {
      setBody("");
      qc.invalidateQueries({ queryKey: ["ticket", number] });
    },
  });
  if (q.isLoading) return <Loading className="h-48" />;
  const t = q.data;
  if (!t) return <Alert>{errorText(q.error)}</Alert>;
  return (
    <div className="space-y-4">
      <BackLink onClick={onBack}>All requests</BackLink>
      <div className="flex items-center gap-3">
        <h2 className="text-xl font-bold">{t.subject}</h2>
        <Badge tone={t.status === "RESOLVED" || t.status === "CLOSED" ? "success" : "warning"}>{statusLabel(t.status)}</Badge>
      </div>
      <ul className="space-y-3">
        {t.messages.map((m) => (
          <li key={m.id} className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${m.from === "CUSTOMER" ? "ml-auto bg-primary text-primary-fg" : "bg-surface-2"}`}>
            <p className="whitespace-pre-line">{m.body}</p>
            <p className="mt-1 text-xs opacity-70">{dateTime(m.at)}</p>
          </li>
        ))}
      </ul>
      {t.status !== "CLOSED" && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            reply.mutate();
          }}
        >
          <Textarea aria-label="Your reply" value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} required />
          {reply.error && <Alert>{errorText(reply.error)}</Alert>}
          <Button type="submit" loading={reply.isPending} disabled={!body.trim()}>
            Send reply
          </Button>
        </form>
      )}
    </div>
  );
}

export function Support({ bookingRef }: { bookingRef?: string }) {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["tickets"], queryFn: () => api<TicketRow[]>("me/tickets") });
  const [open, setOpen] = useState<string>();
  const [subject, setSubject] = useState(bookingRef ? `Help with booking ${bookingRef}` : "");
  const [message, setMessage] = useState("");
  const create = useMutation({
    mutationFn: () => api<Ticket>("support/tickets", { method: "POST", body: { subject, message, bookingRef } }),
    onSuccess: (t) => {
      setSubject("");
      setMessage("");
      qc.invalidateQueries({ queryKey: ["tickets"] });
      setOpen(t.number);
    },
  });

  if (open) return <Thread number={open} onBack={() => setOpen(undefined)} />;

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <Card className="space-y-4 p-5">
        <h2 className="text-lg font-bold">New request</h2>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <Field label="Subject">
            <Input required maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} />
          </Field>
          <Field label="How can we help?">
            <Textarea required maxLength={5000} value={message} onChange={(e) => setMessage(e.target.value)} />
          </Field>
          {create.error && <Alert>{errorText(create.error)}</Alert>}
          <Button type="submit" loading={create.isPending}>
            Send
          </Button>
        </form>
      </Card>
      <section>
        <h2 className="mb-3 text-lg font-bold">Your requests</h2>
        {list.isLoading ? (
          <Loading className="h-24" />
        ) : list.data?.length ? (
          <ul className="space-y-2">
            {list.data.map((t) => (
              <li key={t.number}>
                <button className="w-full text-left" onClick={() => setOpen(t.number)}>
                  <Card className="flex items-center justify-between p-3 hover:bg-surface-2">
                    <span>
                      <span className="block font-medium">{t.subject}</span>
                      <span className="text-xs text-muted">
                        {t.number} · updated {dateTime(t.updatedAt)}
                      </span>
                    </span>
                    <Badge tone={t.status === "RESOLVED" || t.status === "CLOSED" ? "success" : "warning"}>{statusLabel(t.status)}</Badge>
                  </Card>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="No requests yet" />
        )}
      </section>
    </div>
  );
}
