"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Button, Card, Field, Input, Loading, Select } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { setConsent, useConsent } from "@/lib/analytics";
import { billingErrors, cleanAccountText } from "./account-validation";

interface Prefs {
  email: boolean;
  sms: boolean;
  push: boolean;
  whatsapp: boolean;
  marketing: boolean;
}

const CHANNELS: Array<[keyof Prefs, string, string]> = [
  ["email", "Email", "Booking confirmations, vouchers and receipts"],
  ["sms", "SMS", "Booking updates and OTPs"],
  ["whatsapp", "WhatsApp", "Trip updates and chat with your consultant"],
  ["push", "App notifications", "Alerts on the mobile app"],
  ["marketing", "Offers and promotions", "Deals and ideas. Booking updates are always sent."],
];

export function NotificationPrefs() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["prefs"], queryFn: () => api<Prefs>("me/notification-preferences") });
  const save = useMutation({
    mutationFn: (patch: Partial<Prefs>) => api<Prefs>("me/notification-preferences", { method: "PUT", body: patch }),
    onSuccess: (p) => qc.setQueryData(["prefs"], p),
  });
  return (
    <Card className="space-y-3 p-5">
      <h2 className="text-lg font-bold">How we contact you</h2>
      {q.isLoading ? (
        <Loading className="h-32" />
      ) : (
        <ul className="divide-y divide-border">
          {CHANNELS.map(([key, label, hint]) => (
            <li key={key}>
              <label className="flex cursor-pointer items-center justify-between gap-4 py-3">
                <span>
                  <span className="block font-medium">{label}</span>
                  <span className="text-xs text-muted">{hint}</span>
                </span>
                <input type="checkbox" className="size-5" checked={q.data?.[key] ?? false} disabled={save.isPending} onChange={(e) => save.mutate({ [key]: e.target.checked })} />
              </label>
            </li>
          ))}
        </ul>
      )}
      {(q.error || save.error) && <Alert>{errorText(q.error ?? save.error)}</Alert>}
    </Card>
  );
}

/** GST state codes, as printed on tax invoices. */
const STATES: Array<[string, string]> = [
  ["01", "Jammu and Kashmir"], ["02", "Himachal Pradesh"], ["03", "Punjab"], ["04", "Chandigarh"], ["05", "Uttarakhand"], ["06", "Haryana"],
  ["07", "Delhi"], ["08", "Rajasthan"], ["09", "Uttar Pradesh"], ["10", "Bihar"], ["11", "Sikkim"], ["12", "Arunachal Pradesh"],
  ["13", "Nagaland"], ["14", "Manipur"], ["15", "Mizoram"], ["16", "Tripura"], ["17", "Meghalaya"], ["18", "Assam"],
  ["19", "West Bengal"], ["20", "Jharkhand"], ["21", "Odisha"], ["22", "Chhattisgarh"], ["23", "Madhya Pradesh"], ["24", "Gujarat"],
  ["26", "Dadra and Nagar Haveli and Daman and Diu"], ["27", "Maharashtra"], ["29", "Karnataka"], ["30", "Goa"], ["31", "Lakshadweep"],
  ["32", "Kerala"], ["33", "Tamil Nadu"], ["34", "Puducherry"], ["35", "Andaman and Nicobar Islands"], ["36", "Telangana"],
  ["37", "Andhra Pradesh"], ["38", "Ladakh"],
];
const STATE_CODES = new Set(STATES.map(([code]) => code));

interface Billing {
  name: string;
  gstin: string | null;
  stateCode: string;
  address: string | null;
}

function BillingForm({ initial }: { initial: Billing | null }) {
  const [f, setF] = useState({ name: initial?.name ?? "", gstin: initial?.gstin ?? "", stateCode: initial?.stateCode ?? "", address: initial?.address ?? "" });
  const [errors, setErrors] = useState<Partial<Record<keyof typeof f, string>>>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setF((s) => ({ ...s, [k]: e.target.value })); setErrors((current) => ({ ...current, [k]: undefined })); };
  const save = useMutation({ mutationFn: () => api("me/billing-profile", { method: "PUT", body: { name: cleanAccountText(f.name), gstin: f.gstin.trim().toUpperCase() || undefined, stateCode: f.stateCode, address: f.address.trim() || undefined } }) });
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        const next = billingErrors(f, STATE_CODES);
        setErrors(next);
        if (!Object.values(next).some(Boolean) && !save.isPending) save.mutate();
      }}
    >
      <Field label="Name on invoice" error={errors.name}>
        <Input required value={f.name} onChange={set("name")} maxLength={150} aria-invalid={!!errors.name} />
      </Field>
      <Field label="GSTIN (optional)" hint="Add it to claim input tax credit on your invoice." error={errors.gstin}>
        <Input value={f.gstin} onChange={set("gstin")} maxLength={15} className="uppercase" aria-invalid={!!errors.gstin} />
      </Field>
      <Field label="State" error={errors.stateCode}>
        <Select required value={f.stateCode} onChange={set("stateCode")} aria-invalid={!!errors.stateCode}>
          <option value="">Choose a state</option>
          {STATES.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Address (optional)" error={errors.address}>
        <Input value={f.address} onChange={set("address")} maxLength={300} aria-invalid={!!errors.address} />
      </Field>
      <div className="space-y-3 sm:col-span-2">
        {save.error && <Alert>{errorText(save.error)}</Alert>}
        {save.isSuccess && <Alert tone="success">Saved. New invoices will use these details.</Alert>}
        <Button type="submit" loading={save.isPending}>
          Save billing details
        </Button>
      </div>
    </form>
  );
}

export function BillingProfile() {
  const q = useQuery({ queryKey: ["billing-profile"], queryFn: () => api<Billing | null>("me/billing-profile") });
  return (
    <Card className="space-y-3 p-5">
      <h2 className="text-lg font-bold">Billing details</h2>
      <p className="text-sm text-muted">Used on GST invoices. The state decides whether your invoice shows CGST and SGST or IGST.</p>
      {q.isLoading ? <Loading className="h-32" /> : <BillingForm key={q.dataUpdatedAt} initial={q.data ?? null} />}
    </Card>
  );
}

export function PrivacyChoices() {
  const c = useConsent();
  const save = useMutation({
    mutationFn: async (next: { analytics: boolean; ads: boolean }) => {
      await api("me/consent", { method: "PUT", body: next });
      setConsent(next);
    },
  });
  return (
    <Card className="space-y-3 p-5">
      <h2 className="text-lg font-bold">Privacy choices</h2>
      <p className="text-sm text-muted">You can change your mind at any time. Essential cookies that keep you signed in are always on.</p>
      <label className="flex items-center justify-between gap-4 py-1">
        <span>Usage measurement</span>
        <input type="checkbox" className="size-5" checked={c.analytics} disabled={save.isPending} onChange={(e) => save.mutate({ analytics: e.target.checked, ads: e.target.checked ? c.ads : false })} />
      </label>
      <label className="flex items-center justify-between gap-4 py-1">
        <span>Advertising measurement</span>
        <input type="checkbox" className="size-5" checked={c.ads} disabled={save.isPending || !c.analytics} onChange={(e) => save.mutate({ analytics: c.analytics, ads: e.target.checked })} />
      </label>
      {save.error && <Alert>{errorText(save.error)}</Alert>}
    </Card>
  );
}
