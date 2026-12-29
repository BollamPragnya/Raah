"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { DataTable, PageHeader, Stat } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, Select } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { date, rupees, statusLabel } from "@/lib/format";
import { useSession } from "@/hooks/use-session";
import { FlyPointsSettingsCard } from "./settings-card";

interface Account {
  userId: string;
  points: number;
  lifetimePoints: number;
  tier: string;
  tierSince: string;
  user: { name: string | null; phone: string | null; email: string | null } | null;
}
interface Liability {
  accounts: number;
  outstandingPoints: number;
  outstandingValuePaise: number;
}

const TONE: Record<string, "neutral" | "info" | "warning" | "success"> = { MEMBER: "neutral", SILVER: "info", GOLD: "warning", PLATINUM: "success" };
const SERVICE: Record<string, string> = { packages: "Holidays", experiences: "Experiences", events: "Events", cruises: "Cruises", "cruise-sailings": "Cruise sailings", flights: "Flights", hotels: "Hotels", bus: "Bus", cabs: "Cabs", "self-drive": "Self-drive" };

/** How much a customer spends (before GST and TCS) for one Fly Point, per service. Changes apply to trips completed from then on. */
function EarningRates({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const rates = useQuery({ queryKey: ["loyalty-rates"], queryFn: () => api<Record<string, number>>("admin/loyalty/rates") });
  const [edit, setEdit] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (category: string) => api<Record<string, number>>("admin/loyalty/rates", { method: "POST", body: { category, paisePerPoint: Math.round(Number(edit[category]) * 100) } }),
    onSuccess: (r, category) => {
      qc.setQueryData(["loyalty-rates"], r);
      setEdit((e) => ({ ...e, [category]: "" }));
    },
  });
  return (
    <Card className="space-y-3 p-5">
      <h2 className="font-semibold">Earning rates</h2>
      <p className="text-sm text-muted">Rupees a customer pays, before GST and TCS, for one Fly Point. Lower a rate where margins are thin, such as flights. Changes apply to trips completed from now on.</p>
      {rates.error && <Alert>{errorText(rates.error)}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Object.entries(rates.data ?? {}).map(([category, paise]) => (
          <form
            key={category}
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate(category);
            }}
          >
            <Field label={`${SERVICE[category] ?? category}: INR per point`}>
              <Input type="number" min={10} max={10000} step={1} disabled={!canEdit} placeholder={String(paise / 100)} value={edit[category] ?? ""} onChange={(e) => setEdit((s) => ({ ...s, [category]: e.target.value }))} />
            </Field>
            {canEdit && (
              <Button type="submit" variant="secondary" loading={save.isPending && save.variables === category} disabled={!edit[category]}>
                Save
              </Button>
            )}
          </form>
        ))}
      </div>
      {save.error && <Alert>{errorText(save.error)}</Alert>}
    </Card>
  );
}

export default function LoyaltyPage() {
  const qc = useQueryClient();
  const { can } = useSession();
  const [tier, setTier] = useState("");
  const [search, setSearch] = useState("");
  const [adj, setAdj] = useState({ userId: "", points: "", note: "" });
  const liab = useQuery({ queryKey: ["loyalty-liab"], queryFn: () => api<Liability>("admin/loyalty/liability"), enabled: can("ADMIN", "FINANCE") });
  const q = useQuery({ queryKey: ["loyalty", tier, search], queryFn: () => api<Account[]>("admin/loyalty/accounts", { query: { tier, search } }) });
  const adjust = useMutation({
    mutationFn: () => api("admin/loyalty/adjust", { method: "POST", body: { userId: adj.userId, points: Number(adj.points), note: adj.note } }),
    onSuccess: () => {
      setAdj({ userId: "", points: "", note: "" });
      qc.invalidateQueries({ queryKey: ["loyalty"] });
      qc.invalidateQueries({ queryKey: ["loyalty-liab"] });
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Fly Points" subtitle="Earned after the trip on money kept (before GST and TCS), more at higher tiers. What a point is worth, how much of a booking points can pay and when they expire are set below. Tiers follow the points earned in the last 12 months." />
      {liab.data && (
        <div className="grid gap-4 sm:grid-cols-3">
          <Stat label="Members with points" value={liab.data.accounts} />
          <Stat label="Outstanding points" value={liab.data.outstandingPoints.toLocaleString("en-IN")} />
          <Stat label="Value if all redeemed" value={rupees(liab.data.outstandingValuePaise)} hint="What this costs us" />
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <div className="w-48">
          <Select aria-label="Tier" value={tier} onChange={(e) => setTier(e.target.value)}>
            <option value="">All tiers</option>
            {["MEMBER", "SILVER", "GOLD", "PLATINUM"].map((t) => <option key={t} value={t}>{statusLabel(t)}</option>)}
          </Select>
        </div>
        <div className="w-72">
          <Input aria-label="Search" placeholder="Search name, phone or email" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        rowKey={(a) => a.userId}
        empty="No members yet"
        onRow={(a) => setAdj((s) => ({ ...s, userId: a.userId }))}
        columns={[
          { header: "Customer", cell: (a) => (<span><span className="font-medium">{a.user?.name ?? "Unnamed"}</span><span className="block text-xs text-muted">{a.user?.phone ?? a.user?.email ?? a.userId.slice(0, 8)}</span></span>) },
          { header: "Tier", cell: (a) => <Badge tone={TONE[a.tier] ?? "neutral"}>{statusLabel(a.tier)}</Badge> },
          { header: "Points", cell: (a) => <span className="font-semibold">{a.points.toLocaleString("en-IN")}</span> },
          { header: "Lifetime", cell: (a) => a.lifetimePoints.toLocaleString("en-IN") },
          { header: "Tier since", cell: (a) => date(a.tierSince) },
        ]}
      />
      {can("ADMIN", "FINANCE", "SUPPORT_AGENT") && <FlyPointsSettingsCard canEdit={can("ADMIN")} canAudit={can("ADMIN", "FINANCE")} />}
      <EarningRates canEdit={can("ADMIN")} />
      {can("ADMIN") && (
        <Card className="space-y-3 p-5">
          <h2 className="font-semibold">Adjust points</h2>
          <p className="text-sm text-muted">For goodwill or corrections. Click a row above to pick the customer. Every adjustment is logged with your name and reason.</p>
          <form
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
            onSubmit={(e) => {
              e.preventDefault();
              adjust.mutate();
            }}
          >
            <Field label="Customer id">
              <Input required pattern="[0-9a-fA-F\-]{36}" value={adj.userId} onChange={(e) => setAdj((s) => ({ ...s, userId: e.target.value }))} />
            </Field>
            <Field label="Points (negative removes)">
              <Input type="number" required step="1" value={adj.points} onChange={(e) => setAdj((s) => ({ ...s, points: e.target.value }))} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Reason">
                <Input required minLength={3} maxLength={200} value={adj.note} onChange={(e) => setAdj((s) => ({ ...s, note: e.target.value }))} />
              </Field>
            </div>
            <div className="sm:col-span-2 lg:col-span-4">
              {adjust.error && <Alert>{errorText(adjust.error)}</Alert>}
              {adjust.isSuccess && <Alert tone="success">Points adjusted.</Alert>}
              <Button type="submit" className="mt-3" loading={adjust.isPending}>Apply adjustment</Button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
