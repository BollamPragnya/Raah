"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DataTable, KeyValue, PageHeader, Stat } from "@/components/ui/data";
import { toast } from "@/components/ui/toast";
import { Alert, Badge, Button, Card, Skeleton } from "@/components/ui/kit";
import { useTenantSession } from "@/hooks/use-tenant";
import { api, errorText } from "@/lib/api";
import { date, dateTime, rupees, statusLabel } from "@/lib/format";
import { payOnline } from "@/lib/pay-online";

interface View {
  profile: { stage: string; joiningFeePaise: number; depositPaise: number; depositRefundable: boolean; joiningFeeRefundable: boolean };
  installments: Array<{ id: string; seq: number; amountPaise: number; dueDate: string; status: string }>;
  deposit: { requiredPaise: number; heldPaise: number; history: Array<{ id: string; kind: string; amountPaise: number; balanceAfterPaise: number; createdAt: string }> };
  documents: Array<{ id: string; name: string; status: string; note: string | null }>;
  territories: Array<{ id: string; exclusive: boolean; territory: { name: string; level: string } }>;
  blockers: string[];
  feePaidPaise: number;
}

/** A franchise's own view of what it owes, what it has paid, its deposit, documents and territories. */
export default function FranchisePage() {
  const qc = useQueryClient();
  const { active, can } = useTenantSession();
  const q = useQuery({ queryKey: ["tenant-franchise", active?.id], enabled: Boolean(active), queryFn: () => api<View>("tenant/franchise") });
  const pay = useMutation({
    mutationFn: (v: { type: string; targetId?: string }) => payOnline(v),
    onSuccess: (r) => { void qc.invalidateQueries({ queryKey: ["tenant-franchise"] }); r.status === "SUCCEEDED" ? toast.success("Payment received. Thank you.") : toast.info("Your payment is being confirmed. This page updates when it is."); },
    onError: (e) => toast.error(errorText(e)),
  });
  if (q.isLoading) return <Skeleton className="h-96" />;
  if (!q.data) return <Alert>{errorText(q.error)}</Alert>;
  const v = q.data;
  const owed = v.deposit.requiredPaise - v.deposit.heldPaise;
  const canPay = can("finance:write");

  return (
    <div className="space-y-6">
      <PageHeader title="My franchise" subtitle="Your joining fee, security deposit, documents and territories."><Badge tone={v.profile.stage === "ACTIVE" ? "success" : "warning"}>{statusLabel(v.profile.stage)}</Badge></PageHeader>
      {v.blockers.length > 0 && v.profile.stage !== "ACTIVE" && <Alert tone="warning">Before your franchise can go live: {v.blockers.join("; ")}.</Alert>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Joining fee" value={rupees(v.profile.joiningFeePaise)} hint={`${rupees(v.feePaidPaise)} paid${v.profile.joiningFeeRefundable ? " · refundable" : ""}`} />
        <Stat label="Security deposit held" value={rupees(v.deposit.heldPaise)} hint={`of ${rupees(v.deposit.requiredPaise)}${v.profile.depositRefundable ? " · refundable" : " · non-refundable"}`} tone="accent" />
        <Stat label="Territories" value={v.territories.length} hint={v.territories.map((t) => t.territory.name).join(", ") || "None assigned yet"} tone="success" />
      </div>

      <Card className="space-y-3 p-5">
        <h2 className="font-bold">Joining fee payments</h2>
        <DataTable rows={v.installments} rowKey={(i) => i.id} empty="No joining fee is due" columns={[
          { header: "#", cell: (i) => i.seq }, { header: "Amount", cell: (i) => rupees(i.amountPaise) }, { header: "Due", cell: (i) => date(i.dueDate) },
          { header: "Status", cell: (i) => <Badge tone={i.status === "PAID" ? "success" : i.status === "PENDING" ? "warning" : "neutral"}>{statusLabel(i.status)}</Badge> },
          { header: "", cell: (i) => i.status === "PENDING" && canPay && <Button loading={pay.isPending && pay.variables?.targetId === i.id} onClick={() => pay.mutate({ type: "FRANCHISE_JOINING_FEE", targetId: i.id })}>Pay online</Button> },
        ]} />
      </Card>

      <Card className="space-y-3 p-5">
        <div className="flex items-center justify-between"><h2 className="font-bold">Security deposit</h2>{owed > 0 && canPay && <Button loading={pay.isPending && !pay.variables?.targetId} onClick={() => pay.mutate({ type: "FRANCHISE_SECURITY_DEPOSIT" })}>Pay {rupees(owed)} online</Button>}</div>
        <DataTable rows={v.deposit.history} rowKey={(h) => h.id} empty="No deposit paid yet" columns={[
          { header: "When", cell: (h) => dateTime(h.createdAt) }, { header: "Kind", cell: (h) => statusLabel(h.kind) }, { header: "Amount", cell: (h) => rupees(h.amountPaise) }, { header: "Balance", cell: (h) => rupees(h.balanceAfterPaise) },
        ]} />
      </Card>

      {v.documents.length > 0 && (
        <Card className="space-y-3 p-5">
          <h2 className="font-bold">Required documents</h2>
          <KeyValue rows={v.documents.map((d) => [d.name, <span key={d.id}><Badge tone={d.status === "VERIFIED" ? "success" : d.status === "REJECTED" ? "danger" : "neutral"}>{statusLabel(d.status)}</Badge>{d.note ? ` · ${d.note}` : ""}</span>] as [string, React.ReactNode])} />
          <p className="text-sm text-muted">Send these to Raah; the status updates when they are verified.</p>
        </Card>
      )}
    </div>
  );
}
