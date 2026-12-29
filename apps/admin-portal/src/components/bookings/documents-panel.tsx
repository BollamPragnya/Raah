"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Alert, Badge, Button, Card, Field, Input, Select } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { dateTime, statusLabel } from "@/lib/format";
import { uploadAsset } from "@/lib/upload";
import { confirmDialog } from "@/components/ui/confirm";

interface DocumentsView {
  ref: string;
  fullyPaid: boolean;
  docsSentAt: string | null;
  canManage: boolean;
  canSend: boolean;
  blockers: string[];
  checklist: Array<{ kind: string; label: string; required: boolean; done: boolean; auto: boolean }>;
  documents: Array<{ id: string; kind: string; title: string; mime: string; createdAt: string; uploaded: boolean }>;
  messages: Array<{ id: string; event: string; channel: string; to: string; status: string; providerMessageId: string | null; attempts: number; error: string | null; at: string; documents: string[] }>;
}

const KINDS: Array<[string, string]> = [
  ["HOTEL_VOUCHER", "Hotel voucher"],
  ["TRANSFER_VOUCHER", "Transfer voucher"],
  ["ACTIVITY_VOUCHER", "Activity voucher"],
  ["TICKET", "Ticket"],
  ["OTHER", "Other document"],
];
const STATUS_TONE: Record<string, "success" | "warning" | "danger" | "neutral" | "info"> = { SENT: "success", DELIVERED: "success", QUEUED: "info", SKIPPED: "warning", FAILED: "danger", DEAD: "danger" };

/**
 * Travel documents for a booking: the checklist of what must be uploaded, the documents themselves, "Send documents to
 * customer" (fully paid and checklist complete) and every message sent, which is the delivery proof for disputes.
 */
export function DocumentsPanel({ bookingRef }: { bookingRef: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["booking-docs", bookingRef], queryFn: () => api<DocumentsView>(`ops/bookings/${bookingRef}/documents`), refetchInterval: 20_000 });
  const fileRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState("HOTEL_VOUCHER");
  const [title, setTitle] = useState("");
  const [progress, setProgress] = useState<number>();
  const refresh = () => qc.invalidateQueries({ queryKey: ["booking-docs", bookingRef] });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const asset = await uploadAsset(file, "BOOKING_DOCUMENT", { onProgress: setProgress });
      return api(`ops/bookings/${bookingRef}/documents`, { method: "POST", body: { assetId: asset.assetId, kind, title: title.trim() || undefined } });
    },
    onSettled: () => setProgress(undefined),
    onSuccess: () => {
      setTitle("");
      if (fileRef.current) fileRef.current.value = "";
      refresh();
    },
  });
  const remove = useMutation({ mutationFn: (id: string) => api(`ops/bookings/${bookingRef}/documents/${id}`, { method: "DELETE" }), onSuccess: refresh });
  const send = useMutation({ mutationFn: () => api<{ results: Array<{ channel: string; status: string }> }>(`ops/bookings/${bookingRef}/documents/send`, { method: "POST" }), onSuccess: refresh });
  const open = useMutation({
    mutationFn: (id: string) => api<{ url: string }>(`ops/bookings/${bookingRef}/documents/${id}/download`),
    onSuccess: (r) => window.open(r.url, "_blank", "noopener"),
  });

  if (q.isLoading) return null;
  if (q.error) return <Alert>{errorText(q.error)}</Alert>;
  const d = q.data!;
  const error = upload.error ?? remove.error ?? send.error ?? open.error;

  return (
    <Card className="space-y-5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Travel documents</h2>
        {d.docsSentAt ? <Badge tone="success">Sent {dateTime(d.docsSentAt)}</Badge> : <Badge tone="warning">Not sent yet</Badge>}
      </div>

      <ul className="grid gap-2 text-sm sm:grid-cols-2">
        {d.checklist.map((c) => (
          <li key={c.kind} className="flex items-center gap-2">
            <span className={c.done ? "text-success" : c.required ? "text-danger" : "text-muted"} aria-hidden>
              {c.done ? "✓" : "○"}
            </span>
            {c.label}
            {c.auto && <span className="text-xs text-muted">(made automatically)</span>}
            {c.required && !c.done && <Badge tone="danger">Required</Badge>}
          </li>
        ))}
      </ul>

      {error && <Alert>{errorText(error)}</Alert>}
      {send.data && <Alert tone="success">{`Documents sent: ${send.data.results.map((r) => `${r.channel.toLowerCase()} ${statusLabel(r.status).toLowerCase()}`).join(", ") || "no contact details on the booking"}.`}</Alert>}

      {d.canManage && (
        <div className="grid gap-3 rounded-xl border border-border p-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
          <Field label="Document type">
            <Select value={kind} onChange={(e) => setKind(e.target.value)}>
              {KINDS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Title (optional)">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="e.g. Hotel voucher - Taj Exotica" />
          </Field>
          <Field label="File (PDF, JPG or PNG, up to 10 MB)">
            <input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png" className="block w-full text-sm" />
          </Field>
          <Button
            loading={upload.isPending}
            onClick={() => {
              const f = fileRef.current?.files?.[0];
              if (f) upload.mutate(f);
            }}
          >
            {progress !== undefined ? `Uploading ${progress}%` : "Upload"}
          </Button>
        </div>
      )}

      <ul className="divide-y divide-border text-sm">
        {d.documents.length === 0 && <li className="py-2 text-muted">No documents yet. The confirmation and receipts appear here as payments come in.</li>}
        {d.documents.map((doc) => (
          <li key={doc.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>
              <span className="font-medium">{doc.title}</span> <span className="text-xs text-muted">· {doc.uploaded ? "uploaded" : "generated"} {dateTime(doc.createdAt)}</span>
            </span>
            <span className="flex gap-2">
              <Button variant="ghost" loading={open.isPending && open.variables === doc.id} onClick={() => open.mutate(doc.id)}>
                Open
              </Button>
              {doc.uploaded && d.canManage && (
                <Button variant="ghost" onClick={async () => (await confirmDialog(`Remove ${doc.title}?`)) && remove.mutate(doc.id)}>
                  Remove
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>

      {d.canManage && (
        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
          <Button disabled={!d.canSend} loading={send.isPending} onClick={async () => (await confirmDialog(d.docsSentAt ? "Send the documents again?" : "Send the itinerary and vouchers to the customer by email and WhatsApp?")) && send.mutate()}>
            {d.docsSentAt ? "Send documents again" : "Send documents to customer"}
          </Button>
          {!d.canSend && <span className="text-sm text-muted">{d.blockers.join(" · ")}</span>}
        </div>
      )}

      <div className="border-t border-border pt-3">
        <h3 className="mb-2 text-sm font-semibold">Messages sent (delivery proof)</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-muted">
              <tr>
                <th className="py-2">When</th>
                <th>Message</th>
                <th>Channel</th>
                <th>To</th>
                <th>Status</th>
                <th>Attached</th>
              </tr>
            </thead>
            <tbody>
              {d.messages.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-2 text-muted">
                    Nothing sent yet.
                  </td>
                </tr>
              )}
              {d.messages.map((m) => (
                <tr key={m.id} className="border-t border-border align-top">
                  <td className="py-2">{dateTime(m.at)}</td>
                  <td>{statusLabel(m.event.replace(/^booking\./, "").replace(/\./g, "_"))}</td>
                  <td>{m.channel === "WHATSAPP" ? "WhatsApp" : "Email"}</td>
                  <td className="break-all">{m.to}</td>
                  <td>
                    <Badge tone={STATUS_TONE[m.status] ?? "neutral"}>{m.status === "SKIPPED" ? "Not sent (channel not set up)" : statusLabel(m.status)}</Badge>
                    {m.providerMessageId && <span className="block text-xs text-muted">{m.providerMessageId}</span>}
                    {m.error && m.status !== "SKIPPED" && <span className="block text-xs text-danger">{m.error}</span>}
                  </td>
                  <td className="text-xs text-muted">{m.documents.join(", ") || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Card>
  );
}
