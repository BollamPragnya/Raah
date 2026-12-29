"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Button, Card, Field, Input } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { dateTime, rupees } from "@/lib/format";

type TierName = "MEMBER" | "SILVER" | "GOLD" | "PLATINUM";
interface Tier {
  tier: TierName;
  label: string;
  minQualifyingPoints: number;
  earnBps: number;
}
export interface FlyPointsSettings {
  paisePer100Points: number;
  maxShareBps: number;
  minRedeemPoints: number;
  expiryMonths: number;
  expiryNoticeDays: number;
  tiers: Tier[];
  updatedAt: string | null;
  updatedBy: string | null;
  outstanding: { accounts: number; outstandingPoints: number; outstandingValuePaise: number };
}
interface Change {
  at: string;
  by: string;
  changes: Array<{ field: string; from: unknown; to: unknown }>;
}

const FIELD: Record<string, string> = { paisePer100Points: "Value of 100 points", maxShareBps: "Most of a booking points can pay", minRedeemPoints: "Fewest points used at a time", expiryMonths: "Points last", expiryNoticeDays: "Expiry reminder", tiers: "Tiers" };

/** How a stored value reads to a person. */
function show(field: string, v: unknown): string {
  if (field === "paisePer100Points") return `100 points = ${rupees(Number(v))}`;
  if (field === "maxShareBps") return `${Number(v) / 100}%`;
  if (field === "expiryMonths") return `${v} months`;
  if (field === "expiryNoticeDays") return `${v} days before`;
  if (field === "minRedeemPoints") return `${Number(v).toLocaleString("en-IN")} points`;
  if (field === "tiers" && Array.isArray(v)) return (v as Tier[]).map((t) => `${t.tier[0]}${t.tier.slice(1).toLowerCase()} ${t.minQualifyingPoints.toLocaleString("en-IN")}+ ×${t.earnBps / 10_000}`).join(", ");
  return String(v);
}

/** "N points = INR X" as paise per 100 points, or nothing when it does not come out in whole hundredths of a paise. */
function per100(points: string, inr: string): number | undefined {
  const p = Number(points);
  const paise = Math.round(Number(inr) * 100);
  if (!Number.isInteger(p) || p <= 0 || !(paise > 0)) return undefined;
  const v = (paise * 100) / p;
  return Number.isInteger(v) ? v : undefined;
}

type Form = { points: string; inr: string; share: string; min: string; months: string; notice: string; tiers: Array<{ tier: TierName; label: string; min: string; times: string }> };
const toForm = (s: FlyPointsSettings): Form => ({
  points: "100",
  inr: String(s.paisePer100Points / 100),
  share: String(s.maxShareBps / 100),
  min: String(s.minRedeemPoints),
  months: String(s.expiryMonths),
  notice: String(s.expiryNoticeDays),
  tiers: s.tiers.map((t) => ({ tier: t.tier, label: t.label, min: String(t.minQualifyingPoints), times: String(t.earnBps / 10_000) })),
});

/**
 * Fly Points settings (admins change them; finance and support can read). A new point value applies only to points
 * earned from then on: points already held keep the value they were earned at, and payments already made never change.
 * Every save is logged with who changed what, from what to what.
 */
export function FlyPointsSettingsCard({ canEdit, canAudit }: { canEdit: boolean; canAudit: boolean }) {
  const qc = useQueryClient();
  const s = useQuery({ queryKey: ["loyalty-settings"], queryFn: () => api<FlyPointsSettings>("admin/loyalty/settings") });
  const history = useQuery({ queryKey: ["loyalty-settings-history"], queryFn: () => api<Change[]>("admin/loyalty/settings/history"), enabled: canAudit });
  const [form, setForm] = useState<Form | null>(null);
  const [review, setReview] = useState(false);
  const save = useMutation({
    mutationFn: (body: unknown) => api<FlyPointsSettings>("admin/loyalty/settings", { method: "PUT", body }),
    onSuccess: (r) => {
      qc.setQueryData(["loyalty-settings"], r);
      qc.invalidateQueries({ queryKey: ["loyalty-settings-history"] });
      qc.invalidateQueries({ queryKey: ["loyalty-liab"] });
      setForm(null);
      setReview(false);
    },
  });

  if (s.error) return <Alert>{errorText(s.error)}</Alert>;
  if (!s.data) return null;
  const cur = s.data;
  const f = form ?? toForm(cur);
  const set = (patch: Partial<Form>) => {
    setForm({ ...f, ...patch });
    setReview(false);
  };
  const value = per100(f.points, f.inr);
  const body = {
    paisePer100Points: value ?? 0,
    maxShareBps: Math.round(Number(f.share) * 100),
    minRedeemPoints: Number(f.min),
    expiryMonths: Number(f.months),
    expiryNoticeDays: Number(f.notice),
    tiers: f.tiers.map((t) => ({ tier: t.tier, minQualifyingPoints: Number(t.min), earnBps: Math.round(Number(t.times) * 10_000) })),
  };
  const before: Record<string, unknown> = { ...cur, tiers: cur.tiers.map(({ tier, minQualifyingPoints, earnBps }) => ({ tier, minQualifyingPoints, earnBps })) };
  const changes = (Object.keys(body) as Array<keyof typeof body>).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(body[k]));
  const valueChanged = changes.includes("paisePer100Points") && value !== undefined;

  return (
    <Card className="space-y-4 p-5">
      <div>
        <h2 className="font-semibold">Fly Points settings</h2>
        <p className="text-sm text-muted">
          What points are worth and how they can be used. A new value applies only to points earned after you save: points customers already hold keep the value they were earned at, and payments already made never change.
          {cur.updatedAt && <> Last changed {dateTime(cur.updatedAt)}.</>}
        </p>
      </div>

      <div className="rounded-xl border border-border bg-surface-2/60 p-4 text-sm">
        <p>
          Now: <strong>100 points = {rupees(cur.paisePer100Points)}</strong> (1 point = ₹{(cur.paisePer100Points / 10_000).toLocaleString("en-IN", { maximumFractionDigits: 4 })}) · up to {cur.maxShareBps / 100}% of a booking · at least {cur.minRedeemPoints} points at a time · points last {cur.expiryMonths} months · reminder {cur.expiryNoticeDays} days before.
        </p>
        <p className="mt-1 text-muted">
          Customers hold {cur.outstanding.outstandingPoints.toLocaleString("en-IN")} points worth {rupees(cur.outstanding.outstandingValuePaise)} (each batch at the value it was earned at).
        </p>
      </div>

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!review) setReview(true);
          else save.mutate(body);
        }}
      >
        <fieldset disabled={!canEdit} className="space-y-4">
          <div>
            <p className="mb-2 text-sm font-medium">What points are worth</p>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Fly Points">
                <Input type="number" min={1} step={1} required value={f.points} onChange={(e) => set({ points: e.target.value })} className="w-32" />
              </Field>
              <span className="pb-2.5 font-semibold">=</span>
              <Field label="Rupees (₹)">
                <Input type="number" min={0.01} step="any" required value={f.inr} onChange={(e) => set({ inr: e.target.value })} className="w-32" />
              </Field>
            </div>
            {value === undefined ? (
              <p className="mt-1 text-sm text-danger">Pick numbers that work out to a whole hundredth of a paise per point, for example 100 points = ₹0.25 or 1 point = ₹0.25.</p>
            ) : (
              <p className="mt-1 text-sm text-muted">That is 100 points = {rupees(value)}, or 1 point = ₹{(value / 10_000).toLocaleString("en-IN", { maximumFractionDigits: 4 })}.</p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Most of a booking points can pay (%)">
              <Input type="number" min={0} max={50} step="any" required value={f.share} onChange={(e) => set({ share: e.target.value })} />
            </Field>
            <Field label="Fewest points used at a time">
              <Input type="number" min={1} max={100000} step={1} required value={f.min} onChange={(e) => set({ min: e.target.value })} />
            </Field>
            <Field label="Points last (months)">
              <Input type="number" min={6} max={120} step={1} required value={f.months} onChange={(e) => set({ months: e.target.value })} />
            </Field>
            <Field label="Expiry reminder (days before)">
              <Input type="number" min={1} max={90} step={1} required value={f.notice} onChange={(e) => set({ notice: e.target.value })} />
            </Field>
          </div>

          <div>
            <p className="mb-2 text-sm font-medium">Tiers (points earned in the last 12 months, and how many times the normal points they earn)</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {f.tiers.map((t, i) => (
                <div key={t.tier} className="space-y-2 rounded-xl border border-border p-3">
                  <p className="font-semibold">{t.label}</p>
                  <Field label="From points">
                    <Input type="number" min={0} step={1} required disabled={i === 0} value={t.min} onChange={(e) => set({ tiers: f.tiers.map((x, j) => (j === i ? { ...x, min: e.target.value } : x)) })} />
                  </Field>
                  <Field label="Earns ×">
                    <Input type="number" min={1} max={5} step="any" required disabled={i === 0} value={t.times} onChange={(e) => set({ tiers: f.tiers.map((x, j) => (j === i ? { ...x, times: e.target.value } : x)) })} />
                  </Field>
                </div>
              ))}
            </div>
          </div>
        </fieldset>

        {review && (
          <Alert tone="warning">
            <p className="font-semibold">Check before saving</p>
            {changes.length === 0 ? (
              <p>Nothing has changed.</p>
            ) : (
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {changes.map((k) => (
                  <li key={k}>
                    {FIELD[k]}: {show(k, before[k])} → <strong>{show(k, body[k])}</strong>
                  </li>
                ))}
              </ul>
            )}
            {valueChanged && (
              <p className="mt-2">
                100 points earned from now on will be worth <strong>{rupees(value!)}</strong> instead of {rupees(cur.paisePer100Points)}. The {cur.outstanding.outstandingPoints.toLocaleString("en-IN")} points customers hold today stay worth {rupees(cur.outstanding.outstandingValuePaise)}.
              </p>
            )}
          </Alert>
        )}
        {save.error && <Alert>{errorText(save.error)}</Alert>}
        {save.isSuccess && !form && <Alert tone="success">Saved. New points are earned at the new value from now on.</Alert>}
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={save.isPending} disabled={value === undefined || (review && changes.length === 0)}>
              {review ? "Confirm and save" : "Review changes"}
            </Button>
            {form && (
              <Button type="button" variant="ghost" onClick={() => { setForm(null); setReview(false); }}>
                Discard
              </Button>
            )}
          </div>
        )}
      </form>

      {canAudit && !!history.data?.length && (
        <div className="space-y-2 border-t border-border pt-4">
          <h3 className="text-sm font-semibold">Change history</h3>
          <ul className="space-y-2 text-sm">
            {history.data.map((h, i) => (
              <li key={i}>
                <span className="text-muted">{dateTime(h.at)} · {h.by}</span>
                <ul className="list-disc pl-5">
                  {h.changes.map((c) => (
                    <li key={c.field}>
                      {FIELD[c.field] ?? c.field}: {show(c.field, c.from)} → {show(c.field, c.to)}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
