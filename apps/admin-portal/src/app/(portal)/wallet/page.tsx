"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, Select } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { rupees } from "@/lib/format";
import { confirmDialog } from "@/components/ui/confirm";

function GiftCards() {
  const [f, setF] = useState({ count: "10", amount: "1000", days: "365" });
  const issue = useMutation({
    mutationFn: () => api<{ codes: string[]; amountPaise: number }>("admin/wallet/gift-cards", { method: "POST", body: { count: Number(f.count), amountPaise: Math.round(Number(f.amount) * 100), expiresInDays: Number(f.days) || undefined } }),
  });
  const download = () => {
    const blob = new Blob([`code,amount_inr\n${issue.data!.codes.map((c) => `${c},${issue.data!.amountPaise / 100}`).join("\n")}\n`], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "gift-cards.csv";
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Card className="space-y-3 p-5">
      <h2 className="font-semibold">Issue gift cards</h2>
      <p className="text-xs text-muted">Codes are shown once, here. Only a hash is stored, so lost codes cannot be recovered. INR 100 to 50,000 per card, up to 500 at a time.</p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="How many">
          <Input type="number" min={1} max={500} value={f.count} onChange={(e) => setF((s) => ({ ...s, count: e.target.value }))} className="w-24" />
        </Field>
        <Field label="Value each (INR)">
          <Input type="number" min={100} max={50000} value={f.amount} onChange={(e) => setF((s) => ({ ...s, amount: e.target.value }))} className="w-32" />
        </Field>
        <Field label="Valid for (days)">
          <Input type="number" min={1} max={1825} value={f.days} onChange={(e) => setF((s) => ({ ...s, days: e.target.value }))} className="w-28" />
        </Field>
        <Button loading={issue.isPending} onClick={async () => (await confirmDialog(`Issue ${f.count} cards of INR ${f.amount} each?`)) && issue.mutate()}>
          Issue
        </Button>
      </div>
      {issue.error && <Alert>{errorText(issue.error)}</Alert>}
      {issue.data && (
        <div className="space-y-2">
          <Alert tone="success">
            Issued {issue.data.codes.length} cards worth {rupees(issue.data.amountPaise)} each. Save them now.
          </Alert>
          <pre className="max-h-40 overflow-auto rounded-lg bg-surface-2 p-3 font-mono text-xs">{issue.data.codes.join("\n")}</pre>
          <Button variant="secondary" onClick={download}>
            Download CSV
          </Button>
        </div>
      )}
    </Card>
  );
}

function Adjust() {
  const [f, setF] = useState({ userId: "", amount: "", direction: "CREDIT", reason: "" });
  // One key per intended adjustment: a double-click or retry cannot post it twice.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const adjust = useMutation({
    mutationFn: () => api("admin/wallet/adjust", { method: "POST", idempotent: key, body: { userId: f.userId.trim(), amountPaise: Math.round(Number(f.amount) * 100), direction: f.direction, reason: f.reason.trim() } }),
    onSuccess: () => {
      setKey(crypto.randomUUID());
      setF({ userId: "", amount: "", direction: "CREDIT", reason: "" });
    },
  });
  return (
    <Card className="space-y-3 p-5">
      <h2 className="font-semibold">Adjust a customer wallet</h2>
      <p className="text-xs text-muted">For goodwill credits or corrections. Every adjustment is recorded in the ledger and the audit log with your reason.</p>
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if ((await confirmDialog(`${f.direction === "CREDIT" ? "Credit" : "Debit"} INR ${f.amount} to this wallet?`))) adjust.mutate();
        }}
      >
        <Field label="Customer id" hint="The user id (UUID) from their booking or lead.">
          <Input required pattern="[0-9a-fA-F\-]{36}" value={f.userId} onChange={(e) => setF((s) => ({ ...s, userId: e.target.value }))} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Direction">
            <Select value={f.direction} onChange={(e) => setF((s) => ({ ...s, direction: e.target.value }))}>
              <option value="CREDIT">Add money</option>
              <option value="DEBIT">Take money</option>
            </Select>
          </Field>
          <Field label="Amount (INR)">
            <Input type="number" required min="0.01" step="0.01" value={f.amount} onChange={(e) => setF((s) => ({ ...s, amount: e.target.value }))} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Reason">
            <Input required minLength={3} maxLength={300} value={f.reason} onChange={(e) => setF((s) => ({ ...s, reason: e.target.value }))} />
          </Field>
        </div>
        <div className="space-y-3 sm:col-span-2">
          {adjust.error && <Alert>{errorText(adjust.error)}</Alert>}
          {adjust.isSuccess && <Alert tone="success">Wallet adjusted.</Alert>}
          <Button type="submit" loading={adjust.isPending}>
            Apply adjustment
          </Button>
        </div>
      </form>
    </Card>
  );
}

function Integrity() {
  const q = useQuery({ queryKey: ["wallet-integrity"], queryFn: () => api<{ ok: boolean; problems: string[] }>("admin/wallet/integrity"), enabled: false });
  return (
    <Card className="space-y-3 p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Ledger check</h2>
          <p className="text-xs text-muted">Confirms debits equal credits, every transaction balances, and stored balances match the entries.</p>
        </div>
        <Button variant="secondary" loading={q.isFetching} onClick={() => q.refetch()}>
          Run check
        </Button>
      </div>
      {q.error && <Alert>{errorText(q.error)}</Alert>}
      {q.data &&
        (q.data.ok ? (
          <Badge tone="success">All balanced</Badge>
        ) : (
          <Alert>
            <ul className="list-disc pl-5">
              {q.data.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </Alert>
        ))}
    </Card>
  );
}

export default function WalletAdmin() {
  return (
    <div className="space-y-6">
      <PageHeader title="Wallet and gift cards" />
      <GiftCards />
      <Adjust />
      <Integrity />
    </div>
  );
}
