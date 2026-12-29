"use client";

import { useState } from "react";
import { ArrowRight, Calculator, Check, ShieldCheck, Sparkles } from "lucide-react";
import { Card, Field, Input, Select, Badge } from "@/components/ui/kit";
import { rupees } from "@/lib/format";

interface MarkupRule {
  id: string;
  name: string;
  scope: string;
  productType: string | null;
  kind: string;
  valueBps: number | null;
  flatPaise: number | null;
  effectiveTo: string | null;
}

interface TaxRule {
  id: string;
  code: string;
  name: string;
  productType: string | null;
  region: string;
  rateBps: number;
  effectiveTo: string | null;
}

const SERVICES = [
  { value: "PACKAGE", label: "Holidays (Packages)" },
  { value: "FLIGHT", label: "Flights" },
  { value: "HOTEL", label: "Hotels" },
  { value: "CRUISE", label: "Cruises" },
  { value: "EXPERIENCE", label: "Experiences & Activities" },
  { value: "EVENT", label: "Events & Concerts" },
  { value: "CAB", label: "Cabs & Transfers" },
  { value: "BUS", label: "Bus Tickets" },
  { value: "SELF_DRIVE", label: "Self-drive Cars" },
];

export function PricingSimulator({
  markups,
  taxes,
}: {
  markups: MarkupRule[];
  taxes: TaxRule[];
}) {
  const [selectedService, setSelectedService] = useState("PACKAGE");
  const [baseCostRupees, setBaseCostRupees] = useState("25000");
  const [isInternational, setIsInternational] = useState(false);

  const cost = Math.max(0, parseFloat(baseCostRupees) || 0);
  const costPaise = Math.round(cost * 100);

  // Active markups only
  const activeMarkups = markups.filter(
    (m) => !m.effectiveTo || new Date(m.effectiveTo) > new Date()
  );

  // Find matching markup: product type specific first, then global
  const matchedMarkup =
    activeMarkups.find(
      (m) => m.scope === "PRODUCT_TYPE" && m.productType === selectedService
    ) ||
    activeMarkups.find((m) => m.scope === "GLOBAL") ||
    null;

  let markupPaise = 0;
  if (matchedMarkup) {
    if (matchedMarkup.kind === "PERCENT") {
      markupPaise = Math.round((costPaise * (matchedMarkup.valueBps ?? 0)) / 10000);
    } else {
      markupPaise = matchedMarkup.flatPaise ?? 0;
    }
  }

  const subtotalPaise = costPaise + markupPaise;

  // Active taxes only
  const activeTaxes = taxes.filter(
    (t) => !t.effectiveTo || new Date(t.effectiveTo) > new Date()
  );

  // Find matching tax: product specific first, then region
  const regionTag = isInternational ? "INTERNATIONAL" : "DOMESTIC";
  const matchedGst =
    activeTaxes.find(
      (t) =>
        t.code === "GST" &&
        t.productType === selectedService &&
        (t.region === regionTag || t.region === "ALL")
    ) ||
    activeTaxes.find(
      (t) =>
        t.code === "GST" &&
        (!t.productType || t.productType === "All") &&
        (t.region === regionTag || t.region === "ALL")
    ) ||
    null;

  const gstRateBps = matchedGst?.rateBps ?? 500; // default 5%
  const gstPaise = Math.round((subtotalPaise * gstRateBps) / 10000);

  // TCS for international
  let tcsPaise = 0;
  if (isInternational) {
    const matchedTcs = activeTaxes.find(
      (t) => t.code === "TCS" && (t.region === "INTERNATIONAL" || t.region === "ALL")
    );
    const tcsRateBps = matchedTcs?.rateBps ?? 500; // default 5%
    tcsPaise = Math.round((subtotalPaise * tcsRateBps) / 10000);
  }

  const totalPayablePaise = subtotalPaise + gstPaise + tcsPaise;
  const grossMarginPercent =
    totalPayablePaise > 0
      ? ((markupPaise / totalPayablePaise) * 100).toFixed(2)
      : "0";

  return (
    <Card className="p-5 border-primary/20 bg-gradient-to-br from-white via-surface to-primary-soft/10">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-border">
        <div className="flex items-center gap-2">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-white shadow-xs">
            <Calculator size={18} />
          </div>
          <div>
            <h3 className="font-bold text-sm text-foreground">
              Live Pricing Waterfall Simulator
            </h3>
            <p className="text-xs text-muted">
              Simulate how current in-force rules compute customer prices for any service
            </p>
          </div>
        </div>
        <Badge tone="success">
          <ShieldCheck size={12} className="mr-1" /> Verified against Production Rules
        </Badge>
      </div>

      <div className="grid gap-4 sm:grid-cols-3 mb-5">
        <Field label="Travel Service">
          <Select
            value={selectedService}
            onChange={(e) => setSelectedService(e.target.value)}
          >
            {SERVICES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Supplier Cost (INR)">
          <Input
            type="number"
            min="0"
            step="100"
            value={baseCostRupees}
            onChange={(e) => setBaseCostRupees(e.target.value)}
            placeholder="e.g. 25000"
          />
        </Field>

        <Field label="Travel Scope">
          <Select
            value={isInternational ? "INTL" : "DOM"}
            onChange={(e) => setIsInternational(e.target.value === "INTL")}
          >
            <option value="DOM">Domestic (India)</option>
            <option value="INTL">International (+TCS)</option>
          </Select>
        </Field>
      </div>

      {/* Waterfall Breakdown Visualizer */}
      <div className="rounded-xl border border-border bg-white p-4">
        <div className="text-xs font-bold text-muted uppercase tracking-wider mb-3">
          Calculation Breakdown:
        </div>
        <div className="grid gap-3 sm:grid-cols-4 text-sm">
          {/* Step 1 */}
          <div className="p-3 rounded-lg bg-surface-2 border border-border/60">
            <span className="block text-xs text-muted">1. Supplier Base Cost</span>
            <span className="text-base font-bold text-foreground">
              {rupees(costPaise)}
            </span>
            <span className="block text-[11px] text-muted mt-0.5">Net supplier fare</span>
          </div>

          {/* Step 2 */}
          <div className="p-3 rounded-lg bg-blue-50/60 border border-blue-200">
            <span className="block text-xs text-blue-800 font-medium">
              2. Applied Markup
            </span>
            <span className="text-base font-bold text-blue-950">
              +{rupees(markupPaise)}
            </span>
            <span className="block text-[11px] text-blue-700 mt-0.5 truncate">
              {matchedMarkup
                ? `${matchedMarkup.name} (${matchedMarkup.kind === "PERCENT" ? `${(matchedMarkup.valueBps ?? 0) / 100}%` : rupees(matchedMarkup.flatPaise ?? 0)})`
                : "No markup configured"}
            </span>
          </div>

          {/* Step 3 */}
          <div className="p-3 rounded-lg bg-amber-50/60 border border-amber-200">
            <span className="block text-xs text-amber-800 font-medium">
              3. GST {matchedGst ? `(${matchedGst.rateBps / 100}%)` : "(5%)"}
            </span>
            <span className="text-base font-bold text-amber-950">
              +{rupees(gstPaise)}
            </span>
            <span className="block text-[11px] text-amber-700 mt-0.5 truncate">
              {matchedGst?.name || "Statutory GST"}
            </span>
          </div>

          {/* Step 4 */}
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-300">
            <span className="block text-xs text-emerald-800 font-bold">
              4. Final Customer Quote
            </span>
            <span className="text-lg font-extrabold text-emerald-950">
              {rupees(totalPayablePaise)}
            </span>
            <span className="block text-[11px] font-semibold text-emerald-700 mt-0.5">
              Gross Margin: {grossMarginPercent}%
            </span>
          </div>
        </div>

        {isInternational && tcsPaise > 0 && (
          <div className="mt-3 p-2.5 rounded-lg bg-purple-50 border border-purple-200 text-xs text-purple-900 flex items-center justify-between">
            <span>
              <strong>TCS (Tax Collected at Source):</strong> Included ₹
              {(tcsPaise / 100).toLocaleString("en-IN")} on international booking.
            </span>
            <span className="font-mono text-purple-700 font-semibold">TCS 5%</span>
          </div>
        )}
      </div>
    </Card>
  );
}

