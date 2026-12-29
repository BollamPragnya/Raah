"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { Alert, Badge, Button, Card, Field, Input, Skeleton } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { dateTime } from "@/lib/format";

interface Settings {
  fxMarginBps: number;
  staleHours: number;
  enabledCurrencies: string[];
  source: "database" | "environment";
  updatedAt: string | null;
  supportedCurrencies: string[];
  chargeable: string[];
  rates: Array<{ currency: string; perInr: number; fetchedAt: string; ageHours: number; stale: boolean }>;
}

function Form({ s }: { s: Settings }) {
  const qc = useQueryClient();
  const [margin, setMargin] = useState(String(s.fxMarginBps / 100));
  const [stale, setStale] = useState(String(s.staleHours));
  const [enabled, setEnabled] = useState<string[]>(s.enabledCurrencies);
  const marginBps = Math.round(Number(margin) * 100);
  const valid = Number.isFinite(marginBps) && marginBps >= 0 && marginBps <= 2000 && Number.isInteger(Number(stale)) && Number(stale) >= 1 && Number(stale) <= 720;
  const save = useMutation({
    mutationFn: () => api<Settings>("admin/currency/settings", { method: "PUT", body: { fxMarginBps: marginBps, staleHours: Number(stale), enabledCurrencies: enabled } }),
    onSuccess: (r) => qc.setQueryData(["currency-settings"], r),
  });
  const refresh = useMutation({ mutationFn: () => api<Settings>("admin/currency/refresh", { method: "POST" }), onSuccess: (r) => qc.setQueryData(["currency-settings"], r) });
  const toggle = (c: string) => setEnabled((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="FX margin (%)" hint="Added to the market rate so we cover the gateway's conversion cost. 0 to 20.">
          <Input type="number" min={0} max={20} step="0.01" value={margin} onChange={(e) => setMargin(e.target.value)} />
        </Field>
        <Field label="Rate goes stale after (hours)" hint="A rate older than this is not used to charge anyone, and the currency is hidden from checkout.">
          <Input type="number" min={1} max={720} step="1" value={stale} onChange={(e) => setStale(e.target.value)} />
        </Field>
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Currencies customers can pay in (besides INR)</legend>
        <div className="flex flex-wrap gap-2">
          {s.supportedCurrencies.map((c) => (
            <label key={c} className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm ${enabled.includes(c) ? "border-primary bg-primary-soft font-semibold" : "border-border"}`}>
              <input type="checkbox" className="sr-only" checked={enabled.includes(c)} onChange={() => toggle(c)} />
              {c}
            </label>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">Charging in another currency needs international payments switched on in the gateway account.</p>
      </fieldset>
      {save.error && <Alert>{errorText(save.error)}</Alert>}
      {save.isSuccess && <Alert tone="success">Saved. New payments use these settings; orders already open keep the rate they locked.</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button loading={save.isPending} disabled={!valid} onClick={() => save.mutate()}>
          Save currency settings
        </Button>
        <Button variant="secondary" loading={refresh.isPending} onClick={() => refresh.mutate()}>
          <RefreshCw className="size-4" aria-hidden /> Refresh rates now
        </Button>
      </div>
      {refresh.error && <Alert>{errorText(refresh.error)}</Alert>}

      <div>
        <h3 className="mb-2 text-sm font-semibold">Stored rates</h3>
        {s.rates.length === 0 ? (
          <p className="text-sm text-muted">No rates stored yet. Enable a currency and refresh.</p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {s.rates.map((r) => (
              <li key={r.currency} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-semibold">{r.currency}</span>
                <span className="tabular-nums text-muted">{r.perInr} per INR</span>
                <span className="text-muted">updated {dateTime(r.fetchedAt)}</span>
                <Badge tone={r.stale ? "danger" : s.chargeable.includes(r.currency) ? "success" : "neutral"}>{r.stale ? `Stale (${r.ageHours}h)` : s.chargeable.includes(r.currency) ? "On at checkout" : "Off"}</Badge>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-xs text-muted">{s.source === "database" ? `Last saved ${s.updatedAt ? dateTime(s.updatedAt) : ""}.` : "Not saved yet: showing the defaults from the server configuration."}</p>
    </div>
  );
}

/** Margin, staleness and enabled currencies (finance only, every change is recorded in the audit log). */
export function CurrencySettings() {
  const q = useQuery({ queryKey: ["currency-settings"], queryFn: () => api<Settings>("admin/currency/settings") });
  return (
    <Card className="space-y-3 p-5">
      <h2 className="text-lg font-bold">Currencies</h2>
      {q.isLoading ? <Skeleton className="h-40" /> : q.error || !q.data ? <Alert>{errorText(q.error)}</Alert> : <Form key={q.data.updatedAt ?? "env"} s={q.data} />}
    </Card>
  );
}
