"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Bills } from "@/components/finance/bills";
import { FeePayments } from "@/components/finance/fee-payments";
import { PageHeader } from "@/components/ui/data";
import { cx } from "@/components/ui/kit";

const TABS = [
  { key: "invoices", label: "Invoices", hint: "What has been billed to businesses, and which invoices are still unpaid." },
  { key: "payments", label: "Payments", hint: "Money actually received or refunded: online, bank transfer or recorded by staff." },
] as const;

function Billing() {
  const router = useRouter();
  const tab = useSearchParams().get("tab") === "payments" ? "payments" : "invoices";
  return (
    <div className="space-y-6">
      <PageHeader title="Billing" subtitle={TABS.find((t) => t.key === tab)!.hint} />
      <div role="tablist" aria-label="Billing" className="flex gap-1 border-b border-border">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => router.replace(`/billing?tab=${t.key}`, { scroll: false })} className={cx("-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors", tab === t.key ? "border-primary text-primary-ink" : "border-transparent text-muted hover:text-foreground")}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === "invoices" ? <Bills /> : <FeePayments />}
    </div>
  );
}

export default function BillingPage() {
  return <Suspense><Billing /></Suspense>;
}
