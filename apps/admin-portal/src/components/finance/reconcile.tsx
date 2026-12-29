"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileUp } from "lucide-react";
import { useRef, useState } from "react";
import { DataTable } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, Select } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";
import { date, rupees, statusLabel } from "@/lib/format";
import { tabFetch } from "@/lib/tab-fetch";

interface Run {
  id: string;
  gateway: string;
  settlementRef: string;
  periodStart: string;
  periodEnd: string;
  grossPaise: number;
  feesPaise: number;
  netPaise: number;
  status: "MATCHED" | "MISMATCH" | string;
}

interface Unmatched {
  kind: string;
  note: string;
  gatewayPaymentId?: string;
  gatewayOrderId?: string;
  currency?: string;
  expectedPaise?: number;
  reportedPaise: number;
  row?: number;
}

interface Outcome {
  id: string;
  gateway: string;
  matched: number;
  unmatched: Unmatched[];
  notInReport: Array<{ gatewayPaymentId: string; amountPaise: number; currency: string; bookingId: string }>;
  parseErrors: Array<{ row: number; message: string }>;
  skipped: number;
  summary: { lines: number; matched: number; unmatched: number; notInReport: number; fxVariances: number; status: string; byCurrency: Record<string, { grossPaise: number; feesPaise: number; netPaise: number; matched: number }> };
}

const WHY: Record<string, string> = {
  UNKNOWN_PAYMENT: "Not in our records",
  AMOUNT_DIFFERS: "Amount differs",
  CURRENCY_DIFFERS: "Currency differs",
  UNKNOWN_REFUND: "Refund we did not issue",
  REFUND_AMOUNT_DIFFERS: "Refund amount differs",
  DUPLICATE_IN_REPORT: "Listed twice",
  UNREADABLE_ROW: "Could not read this line",
};

/** Minor units in the currency they are in (rupees show as ₹, other currencies as their code). */
const amount = (minor: number | undefined, currency = "INR"): string => (minor === undefined ? "-" : currency === "INR" ? rupees(minor) : `${currency} ${(minor / 100).toFixed(2)}`);

async function download(id: string) {
  const res = await tabFetch(`/api/bff/admin/payments/reconcile/${id}/export`, { credentials: "same-origin" });
  if (!res.ok) throw new Error("Could not export this reconciliation");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = (/filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "") ?? [])[1] ?? "reconciliation.csv";
  a.click();
  URL.revokeObjectURL(url);
}

function Result({ outcome }: { outcome: Outcome }) {
  const exp = useMutation({ mutationFn: () => download(outcome.id) });
  const s = outcome.summary;
  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={s.status === "MATCHED" ? "success" : "danger"}>{s.status === "MATCHED" ? "All lines matched" : `${s.unmatched} line${s.unmatched === 1 ? "" : "s"} need attention`}</Badge>
          <span className="text-sm text-muted">
            {s.lines} lines · {s.matched} matched{s.fxVariances ? ` (${s.fxVariances} foreign-currency, settled in INR within the rate tolerance)` : ""}
            {outcome.skipped ? ` · ${outcome.skipped} non-payment lines skipped` : ""}
          </span>
        </div>
        <Button variant="secondary" loading={exp.isPending} onClick={() => exp.mutate()}>
          <Download className="size-4" aria-hidden /> Export CSV
        </Button>
      </div>
      {exp.error && <Alert>{errorText(exp.error)}</Alert>}

      <div className="flex flex-wrap gap-3 text-sm">
        {Object.entries(s.byCurrency).map(([cur, t]) => (
          <div key={cur} className="rounded-xl bg-surface-2 px-3 py-2">
            <p className="text-xs font-bold uppercase tracking-wider text-muted">{cur}</p>
            <p>
              Gross {amount(t.grossPaise, cur)} · fees {amount(t.feesPaise, cur)} · <strong>net {amount(t.netPaise, cur)}</strong>
            </p>
          </div>
        ))}
      </div>

      {outcome.unmatched.length > 0 && (
        <DataTable
          rows={outcome.unmatched}
          rowKey={(u) => `${u.kind}-${u.row ?? ""}-${u.gatewayPaymentId ?? ""}-${u.reportedPaise}`}
          columns={[
            { header: "Reason", cell: (u) => <Badge tone="danger">{WHY[u.kind] ?? statusLabel(u.kind)}</Badge> },
            { header: "Detail", cell: (u) => <span className="text-sm">{u.note}</span> },
            { header: "Payment", cell: (u) => <span className="font-mono text-xs">{u.gatewayPaymentId ?? u.gatewayOrderId ?? "-"}</span> },
            { header: "Line", cell: (u) => u.row ?? "-", className: "text-right" },
            { header: "We have", cell: (u) => amount(u.expectedPaise, u.currency), className: "text-right" },
            { header: "Report says", cell: (u) => amount(u.reportedPaise, u.currency), className: "text-right" },
          ]}
        />
      )}

      {outcome.notInReport.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold">Captured by us, not in this report ({outcome.notInReport.length})</h3>
          <p className="text-xs text-muted">Usually settlement lag: these were paid during the report period and will appear in a later report.</p>
          <ul className="space-y-1 text-sm">
            {outcome.notInReport.slice(0, 20).map((n) => (
              <li key={n.gatewayPaymentId} className="flex justify-between gap-3">
                <span className="font-mono text-xs">{n.gatewayPaymentId}</span>
                <span>{amount(n.amountPaise, n.currency)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

/** Matches a gateway's settlement report against our own records: fetched for one day, or uploaded as the CSV from the gateway dashboard. */
export function Reconcile() {
  const { can } = useSession();
  const qc = useQueryClient();
  const runs = useQuery({ queryKey: ["reconciliations"], enabled: can("ADMIN", "FINANCE"), queryFn: () => api<Run[]>("admin/payments/reconcile") });
  const [gateway, setGateway] = useState("razorpay");
  const [day, setDay] = useState(() => new Date(Date.now() - 86_400_000).toISOString().slice(0, 10));
  const [outcome, setOutcome] = useState<Outcome>();
  const file = useRef<HTMLInputElement>(null);
  const done = (o: Outcome) => {
    setOutcome(o);
    qc.invalidateQueries({ queryKey: ["reconciliations"] });
  };
  const fetchDay = useMutation({ mutationFn: () => api<Outcome>("admin/payments/reconcile", { method: "POST", body: { gateway, day } }), onSuccess: done });
  const upload = useMutation({
    mutationFn: async (f: File) => api<Outcome>("admin/payments/reconcile", { method: "POST", body: { gateway, csv: await f.text() } }),
    onSuccess: done,
  });
  const open = useMutation({ mutationFn: (id: string) => api<Outcome>(`admin/payments/reconcile/${id}`), onSuccess: setOutcome });
  if (!can("ADMIN", "FINANCE")) return null;

  return (
    <section className="payments-settlements space-y-3">
      <div className="payments-section-heading"><div><h2>Settlements</h2><p>Match gateway payouts with your payment records.</p></div><span className="payments-count">Reconciliation</span></div>
      <p className="text-xs text-muted">
        Money the gateways paid out to us, matched against our own records. Upload the settlement report CSV from the Razorpay or Cashfree dashboard, or have us fetch a day. Payments in other currencies are
        checked in the currency the customer was charged.
      </p>
      <div className="payments-reconcile-controls flex flex-wrap items-end gap-3">
        <Field label="Gateway">
          <Select value={gateway} onChange={(e) => setGateway(e.target.value)}>
            <option value="razorpay">Razorpay</option>
            <option value="cashfree">Cashfree</option>
          </Select>
        </Field>
        <input
          ref={file}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          aria-label="Settlement report CSV"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload.mutate(f);
            e.target.value = "";
          }}
        />
        <Button loading={upload.isPending} onClick={() => file.current?.click()}>
          <FileUp className="size-4" aria-hidden /> Upload report CSV
        </Button>
        <Field label="or fetch a day">
          <Input type="date" max={new Date().toISOString().slice(0, 10)} value={day} onChange={(e) => setDay(e.target.value)} />
        </Field>
        <Button variant="secondary" loading={fetchDay.isPending} onClick={() => fetchDay.mutate()}>
          Reconcile this day
        </Button>
      </div>
      {(upload.error || fetchDay.error || open.error) && <Alert>{errorText(upload.error ?? fetchDay.error ?? open.error)}</Alert>}
      {outcome && <Result outcome={outcome} />}
      <DataTable
        rows={runs.data}
        loading={runs.isLoading}
        error={runs.error}
        rowKey={(s) => s.id}
        empty="No reconciliations yet"
        onRow={(s) => open.mutate(s.id)}
        columns={[
          { header: "Period", cell: (s) => `${date(s.periodStart)} to ${date(s.periodEnd)}` },
          { header: "Gateway", cell: (s) => s.gateway },
          { header: "Reference", cell: (s) => <span className="font-mono text-xs">{s.settlementRef}</span> },
          { header: "Gross (INR)", cell: (s) => rupees(s.grossPaise), className: "text-right" },
          { header: "Fees", cell: (s) => rupees(s.feesPaise), className: "text-right" },
          { header: "Net", cell: (s) => <span className="font-semibold">{rupees(s.netPaise)}</span>, className: "text-right" },
          { header: "Result", cell: (s) => <Badge tone={s.status === "MATCHED" ? "success" : "danger"}>{statusLabel(s.status)}</Badge> },
        ]}
      />
    </section>
  );
}
