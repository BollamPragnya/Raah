"use client";
import { CurrencySettings } from "@/components/finance/currency-settings";
import { TaxRates } from "@/components/finance/tax-rates";
import { PageHeader } from "@/components/ui/data";
import { Alert } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";

export default function FinanceSettingsPage() {
  const { can } = useSession();
  if (!can("ADMIN", "FINANCE")) return <Alert>Only the finance team can change these settings.</Alert>;
  return (
    <div className="space-y-6">
      <PageHeader title="Finance settings" subtitle="Currencies customers can pay in and the tax rates we price and invoice with. Every change is recorded in the audit log." />
      <CurrencySettings />
      <TaxRates />
    </div>
  );
}
