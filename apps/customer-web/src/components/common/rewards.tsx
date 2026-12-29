"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Gift } from "lucide-react";
import { useState } from "react";
import { sanitiseWholeNumberInput } from "@/components/common/callback-validation";
import { Alert, Badge, Button, Card, Field, Input, Loading } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { date, rupees } from "@/lib/format";

interface Summary {
  points: number;
  valuePaise: number;
  lifetimePoints: number;
  qualifyingPoints: number;
  tier: string;
  tierLabel: string;
  next?: { tier: string; label: string; pointsNeeded: number };
  percentToNext: number;
  pendingPoints: number;
  expiringSoon: { points: number; on: string } | null;
  rules: { paisePerPoint: number; paisePer100Points: number; minRedeemPoints: number; maxSharePercent: number; expiryMonths: number; expiryNoticeDays: number; walletRedeem: boolean; tiers: Array<{ tier: string; label: string; minQualifyingPoints: number; earnBps: number }> };
  entries: Array<{ id: string; kind: string; points: number; note: string | null; createdAt: string; expiresAt: string | null }>;
}

const TONE: Record<string, "neutral" | "info" | "warning" | "success"> = { MEMBER: "neutral", SILVER: "info", GOLD: "warning", PLATINUM: "success" };
const KIND: Record<string, string> = { EARN: "Earned", REDEEM: "Turned into wallet credit", SPEND: "Used on a booking", RETURN: "Given back", ADJUST: "Adjustment", REVERSAL: "Taken back after a refund", EXPIRE: "Expired" };

/** Fly Points: balance, points on the way, tier, expiry and history. Points are spent at payment, for up to the share of a booking set by Raah. */
export function Rewards() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["loyalty"], queryFn: () => api<Summary>("me/loyalty") });
  const [points, setPoints] = useState("");
  const [pointsError, setPointsError] = useState<string>();
  const redeem = useMutation({
    mutationFn: () => api<Summary & { walletCreditPaise: number }>("me/loyalty/redeem", { method: "POST", body: { points: Number(points) }, idempotent: true }),
    onSuccess: () => {
      setPoints("");
      qc.invalidateQueries({ queryKey: ["loyalty"] });
      qc.invalidateQueries({ queryKey: ["wallet"] });
    },
  });

  if (q.isLoading) return <Loading className="h-64" />;
  if (q.error || !q.data) return <Alert>{errorText(q.error)}</Alert>;
  const s = q.data;
  const worth = Number(points) > 0 ? Math.floor((Number(points) * s.rules.paisePer100Points) / 100) : 0;

  return (
    <div className="space-y-6">
      <Card className="space-y-4 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-muted">Your Fly Points</p>
            <p className="text-4xl font-extrabold tracking-tight">{s.points.toLocaleString("en-IN")}</p>
            {s.pendingPoints > 0 && <p className="text-sm text-muted">+{s.pendingPoints.toLocaleString("en-IN")} on the way from trips you have paid for</p>}
            <p className="text-sm text-muted">Worth {rupees(s.valuePaise)} off your bookings</p>
          </div>
          <Badge tone={TONE[s.tier] ?? "neutral"}>
            <Gift className="size-3.5" aria-hidden /> {s.tierLabel}
          </Badge>
        </div>
        {s.next ? (
          <div className="space-y-1.5">
            <div className="h-2.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={s.percentToNext} aria-valuemin={0} aria-valuemax={100} aria-label={`Progress to ${s.next.label}`}>
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${s.percentToNext}%` }} />
            </div>
            <p className="text-sm text-muted">
              Earn <strong className="text-foreground">{s.next.pointsNeeded.toLocaleString("en-IN")}</strong> more points in the next 12 months to reach {s.next.label}.
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted">You are at our top tier. Thank you for travelling with us.</p>
        )}
      </Card>

      {s.expiringSoon && (
        <Alert tone="warning">
          {s.expiringSoon.points.toLocaleString("en-IN")} Fly Points expire on {date(s.expiringSoon.on)}. Use them on your next booking.
        </Alert>
      )}

      <Card className="space-y-3 p-6">
        <h2 className="text-lg font-bold">Use your Fly Points</h2>
        <p className="text-sm text-muted">
          100 Fly Points earned now = {rupees(s.rules.paisePer100Points)}; points you already have keep the value they were earned at. When you pay for a booking, choose &ldquo;Use Fly Points&rdquo; on the payment page, or on the trip in My Trips when your consultant has sent a payment link. They can pay up to {s.rules.maxSharePercent}% of a booking, and at least {s.rules.minRedeemPoints} at a time.
        </p>
        {s.rules.walletRedeem && (
          <>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const amount = Number(points);
            const next = amount < s.rules.minRedeemPoints || amount > s.points ? `Enter a whole number from ${s.rules.minRedeemPoints} to ${s.points}.` : undefined;
            setPointsError(next);
            if (!next) redeem.mutate();
          }}
        >
          <Field label="Points to redeem" error={pointsError}>
            <Input type="text" inputMode="numeric" required value={points} onChange={(e) => { setPoints(sanitiseWholeNumberInput(e.target.value, String(s.points).length)); setPointsError(undefined); }} aria-invalid={!!pointsError} className="w-44" />
          </Field>
          <Button type="submit" loading={redeem.isPending} disabled={!points || s.points < s.rules.minRedeemPoints}>
            Redeem{worth ? ` for ${rupees(worth)}` : ""}
          </Button>
        </form>
        {redeem.error && <Alert>{errorText(redeem.error)}</Alert>}
        {redeem.isSuccess && <Alert tone="success">Done. {rupees(redeem.data.walletCreditPaise)} was added to your wallet.</Alert>}
          </>
        )}
      </Card>

      <Card className="space-y-3 p-6">
        <h2 className="text-lg font-bold">How it works</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
          <li>You earn 1 Fly Point for every ₹100 you pay (before GST and TCS) on holidays, experiences, cruises, flights, hotels, buses, cabs and self-drive. Some services may earn at a different rate.</li>
          <li>Points show as on the way once you pay, and are yours to use when the trip is over. A refund takes back the points it earned.</li>
          <li>Points expire {s.rules.expiryMonths} months after you earn them. We remind you {s.rules.expiryNoticeDays} days before.</li>
          <li>Your tier follows the points you earned in the last 12 months, and it brings bonus points and member-only offers.</li>
        </ul>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-muted">
              <tr>
                <th className="py-2 pr-4 font-bold">Tier</th>
                <th className="py-2 pr-4 font-bold">Points in 12 months</th>
                <th className="py-2 font-bold">Points per ₹100</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {s.rules.tiers.map((t) => (
                <tr key={t.tier} className={t.tier === s.tier ? "font-semibold text-primary-ink" : ""}>
                  <td className="py-2 pr-4">{t.label}</td>
                  <td className="py-2 pr-4">{t.minQualifyingPoints === 0 ? "Any" : `${t.minQualifyingPoints.toLocaleString("en-IN")}+`}</td>
                  <td className="py-2">{(t.earnBps / 10_000).toFixed(2).replace(/\.?0+$/, "")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="space-y-3 p-6">
        <h2 className="text-lg font-bold">Activity</h2>
        {s.entries.length === 0 ? (
          <p className="text-sm text-muted">Nothing yet. Fly Points appear here after your first completed trip.</p>
        ) : (
          <ul className="divide-y divide-border/70 text-sm">
            {s.entries.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 py-2.5">
                <span>
                  <span className="font-medium">{KIND[e.kind] ?? e.kind}</span>
                  {e.note && <span className="text-muted"> · {e.note}</span>}
                  <span className="block text-xs text-muted">{date(e.createdAt)}</span>
                </span>
                <span className={e.points >= 0 ? "font-semibold text-success" : "font-semibold"}>{e.points > 0 ? "+" : ""}{e.points.toLocaleString("en-IN")}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
