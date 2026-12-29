"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { DataTable, PageHeader } from "@/components/ui/data";
import { OfferCards } from "@/components/offers/offer-cards";
import { CatalogueMarkdowns } from "@/components/offers/catalogue-markdowns";
import { Alert, Badge, Button, Card, Field, Input, Select } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { date, rupees } from "@/lib/format";

interface Coupon {
  id: string;
  code: string;
  description: string | null;
  kind: "PERCENT" | "FLAT";
  valueBps: number | null;
  flatPaise: number | null;
  maxDiscountPaise: number | null;
  minOrderPaise: number | null;
  usageLimit: number | null;
  minTier?: string | null;
  usedCount?: number;
  validFrom: string;
  validTo: string | null;
  active: boolean;
}

function OffersPageInner() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["coupons"], queryFn: () => api<Coupon[]>("admin/offers/coupons") });
  const [f, setF] = useState({ code: "", description: "", kind: "PERCENT", value: "", maxDiscount: "", minOrder: "", usageLimit: "", validTo: "", minTier: "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  const create = useMutation({
    mutationFn: () =>
      api("admin/offers/coupons", {
        method: "POST",
        body: {
          code: f.code.trim().toUpperCase(),
          description: f.description || undefined,
          kind: f.kind,
          ...(f.kind === "PERCENT" ? { valueBps: Math.round(Number(f.value) * 100) } : { flatPaise: Math.round(Number(f.value) * 100) }),
          maxDiscountPaise: f.maxDiscount ? Math.round(Number(f.maxDiscount) * 100) : undefined,
          minOrderPaise: f.minOrder ? Math.round(Number(f.minOrder) * 100) : undefined,
          usageLimit: f.usageLimit ? Number(f.usageLimit) : undefined,
          minTier: f.minTier || undefined,
          validFrom: new Date().toISOString(),
          validTo: f.validTo ? new Date(`${f.validTo}T23:59:59`).toISOString() : undefined,
        },
      }),
    onSuccess: () => {
      setF({ code: "", description: "", kind: "PERCENT", value: "", maxDiscount: "", minOrder: "", usageLimit: "", validTo: "", minTier: "" });
      qc.invalidateQueries({ queryKey: ["coupons"] });
    },
  });
  const toggle = useMutation({ mutationFn: (c: Coupon) => api(`admin/offers/coupons/${c.id}/active`, { method: "PUT", body: { active: !c.active } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["coupons"] }) });

  return (
    <div className="space-y-6">
      <PageHeader title="Coupons and cards" actions={<a className="admin-create-action" href="#create-record">New coupon</a>} />
      <Card className="p-5">
        <h2 id="create-record" className="mb-3 font-semibold">New coupon</h2>
        <form
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <Field label="Code" hint="3-30 letters, digits, - or _">
            <Input required pattern="[A-Za-z0-9_\-]{3,30}" value={f.code} onChange={set("code")} />
          </Field>
          <Field label="Type">
            <Select value={f.kind} onChange={set("kind")}>
              <option value="PERCENT">Percent off</option>
              <option value="FLAT">Flat amount off</option>
            </Select>
          </Field>
          <Field label={f.kind === "PERCENT" ? "Percent (e.g. 10)" : "Amount (INR)"}>
            <Input required type="number" min="0.01" step="0.01" value={f.value} onChange={set("value")} />
          </Field>
          <Field label="Max discount (INR)">
            <Input type="number" min="1" value={f.maxDiscount} onChange={set("maxDiscount")} />
          </Field>
          <Field label="Minimum order (INR)">
            <Input type="number" min="0" value={f.minOrder} onChange={set("minOrder")} />
          </Field>
          <Field label="Total uses">
            <Input type="number" min="1" value={f.usageLimit} onChange={set("usageLimit")} />
          </Field>
          <Field label="Valid until">
            <Input type="date" value={f.validTo} onChange={set("validTo")} />
          </Field>
          <Field label="Loyalty tier needed" hint="Members of this tier and above only">
            <Select value={f.minTier} onChange={set("minTier")}>
              <option value="">Everyone</option>
              <option value="SILVER">Silver and above</option>
              <option value="GOLD">Gold and above</option>
              <option value="PLATINUM">Platinum only</option>
            </Select>
          </Field>
          <Field label="Description">
            <Input value={f.description} onChange={set("description")} maxLength={200} />
          </Field>
          <div className="sm:col-span-2 lg:col-span-4">
            {create.error && <div className="mb-3"><Alert>{errorText(create.error)}</Alert></div>}
            <Button type="submit" loading={create.isPending}>
              Create coupon
            </Button>
          </div>
        </form>
      </Card>
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        rowKey={(c) => c.id}
        empty="No coupons yet"
        columns={[
          { header: "Code", cell: (c) => <span className="font-mono font-semibold">{c.code}</span> },
          { header: "Discount", cell: (c) => (c.kind === "PERCENT" ? `${(c.valueBps ?? 0) / 100}%${c.maxDiscountPaise ? ` up to ${rupees(c.maxDiscountPaise)}` : ""}` : rupees(c.flatPaise ?? 0)) },
          { header: "Min order", cell: (c) => (c.minOrderPaise ? rupees(c.minOrderPaise) : "-") },
          { header: "For", cell: (c) => (c.minTier ? `${c.minTier.charAt(0)}${c.minTier.slice(1).toLowerCase()}+` : "Everyone") },
          { header: "Valid", cell: (c) => `${date(c.validFrom)} to ${c.validTo ? date(c.validTo) : "open"}` },
          { header: "Used", cell: (c) => `${c.usedCount ?? 0}${c.usageLimit ? ` / ${c.usageLimit}` : ""}` },
          { header: "Status", cell: (c) => <Badge tone={c.active ? "success" : "neutral"}>{c.active ? "Active" : "Paused"}</Badge> },
          { header: "", cell: (c) => <Button variant="ghost" loading={toggle.isPending && toggle.variables?.id === c.id} onClick={() => toggle.mutate(c)}>{c.active ? "Pause" : "Resume"}</Button> },
        ]}
      />
    </div>
  );
}

interface Bank {
  id: string;
  name: string;
  bankName: string;
  binPrefixes: string[];
  kind: "PERCENT" | "FLAT";
  valueBps: number | null;
  flatPaise: number | null;
  maxDiscountPaise: number | null;
  minOrderPaise: number | null;
  active: boolean;
  validTo: string | null;
}
interface Flash {
  id: string;
  name: string;
  itemType: string;
  itemId: string;
  discountBps: number;
  quantity: number;
  startsAt: string;
  endsAt: string;
  active: boolean;
}

function BankOffers() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["bank-offers"], queryFn: () => api<Bank[]>("admin/offers/bank") });
  const [f, setF] = useState({ name: "", bank: "", bins: "", kind: "PERCENT", value: "", max: "", min: "" });
  const create = useMutation({
    mutationFn: () =>
      api("admin/offers/bank", {
        method: "POST",
        body: {
          name: f.name.trim(),
          bankName: f.bank.trim(),
          binPrefixes: f.bins.split(",").map((b) => b.trim()).filter(Boolean),
          kind: f.kind,
          ...(f.kind === "PERCENT" ? { valueBps: Math.round(Number(f.value) * 100) } : { flatPaise: Math.round(Number(f.value) * 100) }),
          maxDiscountPaise: f.max ? Math.round(Number(f.max) * 100) : undefined,
          minOrderPaise: f.min ? Math.round(Number(f.min) * 100) : undefined,
          validFrom: new Date().toISOString(),
        },
      }),
    onSuccess: () => {
      setF({ name: "", bank: "", bins: "", kind: "PERCENT", value: "", max: "", min: "" });
      qc.invalidateQueries({ queryKey: ["bank-offers"] });
    },
  });
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold">Bank card offers</h2>
      <p className="text-xs text-muted">Applied automatically when the customer pays with a card whose first digits (BIN) match.</p>
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        rowKey={(b) => b.id}
        empty="No bank offers yet"
        columns={[
          { header: "Offer", cell: (b) => <span className="font-medium">{b.name}</span> },
          { header: "Bank", cell: (b) => b.bankName },
          { header: "Card prefixes", cell: (b) => b.binPrefixes.join(", ") },
          { header: "Discount", cell: (b) => (b.kind === "PERCENT" ? `${(b.valueBps ?? 0) / 100}%${b.maxDiscountPaise ? ` up to ${rupees(b.maxDiscountPaise)}` : ""}` : rupees(b.flatPaise ?? 0)) },
          { header: "State", cell: (b) => <Badge tone={b.active ? "success" : "neutral"}>{b.active ? "Active" : "Paused"}</Badge> },
        ]}
      />
      <form
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <Field label="Offer name">
          <Input required value={f.name} onChange={(e) => setF((s) => ({ ...s, name: e.target.value }))} />
        </Field>
        <Field label="Bank">
          <Input required value={f.bank} onChange={(e) => setF((s) => ({ ...s, bank: e.target.value }))} />
        </Field>
        <Field label="Card prefixes (BIN)" hint="4-8 digits, comma separated">
          <Input required value={f.bins} onChange={(e) => setF((s) => ({ ...s, bins: e.target.value }))} />
        </Field>
        <Field label="Type">
          <Select value={f.kind} onChange={(e) => setF((s) => ({ ...s, kind: e.target.value }))}>
            <option value="PERCENT">Percent off</option>
            <option value="FLAT">Flat off</option>
          </Select>
        </Field>
        <Field label={f.kind === "PERCENT" ? "Percent" : "Amount (INR)"}>
          <Input required type="number" min="0.01" step="0.01" value={f.value} onChange={(e) => setF((s) => ({ ...s, value: e.target.value }))} />
        </Field>
        <Field label="Max discount (INR)">
          <Input type="number" min="1" value={f.max} onChange={(e) => setF((s) => ({ ...s, max: e.target.value }))} />
        </Field>
        <Field label="Minimum order (INR)">
          <Input type="number" min="0" value={f.min} onChange={(e) => setF((s) => ({ ...s, min: e.target.value }))} />
        </Field>
        <div className="flex items-end">
          <Button type="submit" loading={create.isPending}>
            Add bank offer
          </Button>
        </div>
      </form>
      {create.error && <Alert>{errorText(create.error)}</Alert>}
    </section>
  );
}

function FlashDeals() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["flash-deals"], queryFn: () => api<Flash[]>("admin/offers/flash") });
  const [f, setF] = useState({ name: "", itemType: "PACKAGE", itemId: "", pct: "", qty: "20", ends: "" });
  const create = useMutation({
    mutationFn: () => api("admin/offers/flash", { method: "POST", body: { name: f.name.trim(), itemType: f.itemType, itemId: f.itemId.trim(), discountBps: Math.round(Number(f.pct) * 100), quantity: Number(f.qty), startsAt: new Date().toISOString(), endsAt: new Date(`${f.ends}T23:59:59`).toISOString() } }),
    onSuccess: () => {
      setF({ name: "", itemType: "PACKAGE", itemId: "", pct: "", qty: "20", ends: "" });
      qc.invalidateQueries({ queryKey: ["flash-deals"] });
    },
  });
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold">Flash deals</h2>
      <p className="text-xs text-muted">A time-limited discount on one product, capped by how many times it can be used. The product id is the UUID in the catalogue editor address.</p>
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        rowKey={(d) => d.id}
        empty="No flash deals yet"
        columns={[
          { header: "Deal", cell: (d) => <span className="font-medium">{d.name}</span> },
          { header: "Product", cell: (d) => `${d.itemType} ${d.itemId.slice(0, 8)}...` },
          { header: "Discount", cell: (d) => `${d.discountBps / 100}%` },
          { header: "Uses", cell: (d) => d.quantity },
          { header: "Window", cell: (d) => `${date(d.startsAt)} to ${date(d.endsAt)}` },
          { header: "State", cell: (d) => <Badge tone={d.active ? "success" : "neutral"}>{d.active ? "Active" : "Paused"}</Badge> },
        ]}
      />
      <form
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <Field label="Deal name">
          <Input required value={f.name} onChange={(e) => setF((s) => ({ ...s, name: e.target.value }))} />
        </Field>
        <Field label="Product type">
          <Select value={f.itemType} onChange={(e) => setF((s) => ({ ...s, itemType: e.target.value }))}>
            <option value="PACKAGE">Package</option>
            <option value="EXPERIENCE">Experience</option>
            <option value="ROOM_TYPE">Room type</option>
          </Select>
        </Field>
        <Field label="Product id (UUID)">
          <Input required pattern="[0-9a-fA-F\-]{36}" value={f.itemId} onChange={(e) => setF((s) => ({ ...s, itemId: e.target.value }))} />
        </Field>
        <Field label="Discount %" hint="1 to 90">
          <Input required type="number" min="0.01" max="90" step="0.01" value={f.pct} onChange={(e) => setF((s) => ({ ...s, pct: e.target.value }))} />
        </Field>
        <Field label="Number of uses">
          <Input required type="number" min={1} value={f.qty} onChange={(e) => setF((s) => ({ ...s, qty: e.target.value }))} />
        </Field>
        <Field label="Ends on">
          <Input required type="date" min={new Date().toISOString().slice(0, 10)} value={f.ends} onChange={(e) => setF((s) => ({ ...s, ends: e.target.value }))} />
        </Field>
        <div className="sm:col-span-2 lg:col-span-3">
          <Button type="submit" loading={create.isPending}>
            Start flash deal
          </Button>
        </div>
      </form>
      {create.error && <Alert>{errorText(create.error)}</Alert>}
    </section>
  );
}

const TABS = [
  "Storefront Campaigns",
  "Catalogue Markdowns",
  "Coupons & Vouchers",
  "Bank Card Offers",
  "Flash Deals",
] as const;

export type OffersTab = (typeof TABS)[number];

export function OffersView({ initialTab = "Storefront Campaigns" }: { initialTab?: string }) {
  const [tab, setTab] = useState<OffersTab>(() => {
    let requested = initialTab;
    if (typeof window !== "undefined") {
      const qTab = new URLSearchParams(window.location.search).get("tab");
      if (qTab) requested = qTab;
    }
    const lower = requested.toLowerCase();
    if (lower.includes("markdown") || lower.includes("catalogue") || lower.includes("package")) return "Catalogue Markdowns";
    if (lower.includes("coupon") || lower.includes("voucher")) return "Coupons & Vouchers";
    if (lower.includes("bank") || lower.includes("card")) return "Bank Card Offers";
    if (lower.includes("flash") || lower.includes("deal")) return "Flash Deals";
    return "Storefront Campaigns";
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Promotions & Offers Hub"
        subtitle="Manage customer storefront campaigns, inventory catalogue markdowns, checkout coupons, bank cards, and flash sales across all travel services."
      />

      <div className="flex flex-wrap gap-1 border-b border-border" role="tablist" aria-label="Offers">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`-mb-px rounded-t-lg border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
              tab === t ? "border-primary text-primary-ink" : "border-transparent text-muted hover:text-foreground"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "Storefront Campaigns" && <OfferCards />}
      {tab === "Catalogue Markdowns" && <CatalogueMarkdowns />}
      {tab === "Coupons & Vouchers" && <OffersPageInner />}
      {tab === "Bank Card Offers" && <BankOffers />}
      {tab === "Flash Deals" && <FlashDeals />}
    </div>
  );
}

