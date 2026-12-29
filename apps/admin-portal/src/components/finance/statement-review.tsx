"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useState } from "react";
import { DataTable } from "@/components/ui/data";
import { Alert, Badge, Button, Field, Input } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { rupees } from "@/lib/format";
import { tabFetch } from "@/lib/tab-fetch";

interface Row {
  partnerId: string;
  partnerName: string;
  items: number;
  grossPaise: number;
  commissionPaise: number;
  netPaise: number;
  owedPaise: number;
  reviewStatus: "NOT_REVIEWED" | "APPROVED" | "QUERIED" | "CHANGED";
  reviewNote: string | null;
}
interface Overview {
  month: string;
  label: string;
  partners: Row[];
  totals: { items: number; grossPaise: number; commissionPaise: number; netPaise: number };
}

const TONE = { NOT_REVIEWED: "neutral", APPROVED: "success", QUERIED: "warning", CHANGED: "info" } as const;
const TEXT = { NOT_REVIEWED: "To review", APPROVED: "Approved", QUERIED: "Queried", CHANGED: "Changed since review" } as const;

const lastMonth = (): string => {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
};

async function download(partnerId: string, month: string) {
  const res = await tabFetch(`/api/bff/admin/payouts/statements/${partnerId}/${month}/pdf`, { credentials: "same-origin" });
  if (!res.ok) throw new Error("Could not download this statement");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `statement-${month}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Every partner's statement for a month: check the numbers, approve, or query with a note the partner can see. */
export function StatementReview() {
  const qc = useQueryClient();
  const [month, setMonth] = useState(lastMonth);
  const [querying, setQuerying] = useState<string>();
  const [note, setNote] = useState("");
  const q = useQuery({ queryKey: ["statement-review", month], enabled: /^\d{4}-\d{2}$/.test(month), queryFn: () => api<Overview>("admin/payouts/statements", { query: { month } }) });
  const review = useMutation({
    mutationFn: (v: { partnerId: string; decision: "APPROVED" | "QUERIED"; note?: string }) => api(`admin/payouts/statements/${v.partnerId}/${month}/review`, { method: "POST", body: { decision: v.decision, note: v.note } }),
    onSuccess: () => {
      setQuerying(undefined);
      setNote("");
      qc.invalidateQueries({ queryKey: ["statement-review"] });
    },
  });
  const pdf = useMutation({ mutationFn: (partnerId: string) => download(partnerId, month) });

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold">Partner statements</h2>
      <p className="text-xs text-muted">Each partner sees their statement for the month as a PDF. Check it here first; a query is shown to the partner with your note.</p>
      <Field label="Month">
        <Input type="month" value={month} max={new Date().toISOString().slice(0, 7)} onChange={(e) => setMonth(e.target.value)} className="w-48" />
      </Field>
      {(review.error || pdf.error) && <Alert>{errorText(review.error ?? pdf.error)}</Alert>}
      <DataTable
        rows={q.data?.partners}
        loading={q.isLoading}
        error={q.error}
        rowKey={(r) => r.partnerId}
        empty={`No partner earned anything in ${q.data?.label ?? month}`}
        columns={[
          { header: "Partner", cell: (r) => <span className="font-medium">{r.partnerName}</span> },
          { header: "Items", cell: (r) => r.items, className: "text-right" },
          { header: "Sales", cell: (r) => rupees(r.grossPaise), className: "text-right" },
          { header: "Commission", cell: (r) => rupees(r.commissionPaise), className: "text-right" },
          { header: "Payable", cell: (r) => <span className="font-semibold">{rupees(r.netPaise)}</span>, className: "text-right" },
          {
            header: "Review",
            cell: (r) => (
              <div className="space-y-1">
                <Badge tone={TONE[r.reviewStatus]}>{TEXT[r.reviewStatus]}</Badge>
                {r.reviewNote && <p className="max-w-56 text-xs text-muted">{r.reviewNote}</p>}
              </div>
            ),
          },
          {
            header: "",
            cell: (r) =>
              querying === r.partnerId ? (
                <div className="flex items-center gap-2">
                  <Input aria-label="What looks wrong" placeholder="What looks wrong?" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className="w-56" />
                  <Button variant="danger" loading={review.isPending} disabled={note.trim().length < 3} onClick={() => review.mutate({ partnerId: r.partnerId, decision: "QUERIED", note })}>
                    Send query
                  </Button>
                  <Button variant="ghost" onClick={() => setQuerying(undefined)}>
                    Cancel
                  </Button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Button variant="secondary" loading={review.isPending && review.variables?.partnerId === r.partnerId && review.variables.decision === "APPROVED"} onClick={() => review.mutate({ partnerId: r.partnerId, decision: "APPROVED" })}>
                    Approve
                  </Button>
                  <Button variant="ghost" onClick={() => setQuerying(r.partnerId)}>
                    Query
                  </Button>
                  <Button variant="ghost" aria-label={`Download ${r.partnerName} statement`} loading={pdf.isPending && pdf.variables === r.partnerId} onClick={() => pdf.mutate(r.partnerId)}>
                    <Download className="size-4" aria-hidden /> PDF
                  </Button>
                </div>
              ),
          },
        ]}
      />
      {q.data && q.data.partners.length > 0 && (
        <p className="text-sm text-muted">
          {q.data.label}: {q.data.totals.items} items · sales {rupees(q.data.totals.grossPaise)} · commission {rupees(q.data.totals.commissionPaise)} · payable <strong className="text-foreground">{rupees(q.data.totals.netPaise)}</strong>
        </p>
      )}
    </section>
  );
}
