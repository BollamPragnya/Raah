"use client";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import type { Value } from "react-phone-number-input";
import { Alert, Button, Card, Field, Input, Select, Textarea } from "@/components/ui/kit";
import { NumberInput } from "@/components/ui/number-input";
import { api, errorText } from "@/lib/api";
import { track } from "@/lib/analytics";
import { rupees } from "@/lib/format";
import {
  INSURANCE_PLANS,
  INSURANCE_REGIONS,
  SERVICE_META,
  daysBetween,
  insuranceEstimate,
} from "@/lib/services";
import { CallbackPhoneInput } from "./callback-phone-input";
import { callbackEmailError, callbackNameError, callbackPhoneError, cleanCallbackName, sanitiseNameInput } from "./callback-validation";

const today = () => new Date().toISOString().slice(0, 10);

const label = <T extends { id: string; label: string }>(list: readonly T[], id: string): string => list.find((x) => x.id === id)?.label ?? id;

interface Form {
  name: string;
  phone: string;
  email: string;
  to: string;
  date: string;
  endDate: string;
  people: string;
  option: string;
  oldest: string;
  notes: string;
  website: string;
}


/** Request form for travel insurance. Sends a lead that a consultant follows up on. */
export function ServiceEnquiry() {
  const meta = SERVICE_META.insurance;
  const [f, setF] = useState<Form>({
    name: "",
    phone: "",
    email: "",
    to: "india",
    date: "",
    endDate: "",
    people: "1",
    option: "standard",
    oldest: "35",
    notes: "",
    website: "",
  });
  // Trip details come first; contact details are only asked for once the trip is filled in.
  const [consent, setConsent] = useState(false);
  // One key per form: a double click or a retry is saved once.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [errors, setErrors] = useState<Partial<Record<"name" | "phone" | "email", string>>>({});
  const set = (k: keyof Form) => (e: { target: { value: string } }) => {
    setF((s) => ({ ...s, [k]: k === "name" ? sanitiseNameInput(e.target.value) : e.target.value }));
    if (k === "name" || k === "email") setErrors((current) => ({ ...current, [k]: undefined }));
  };

  const people = Math.max(1, Number(f.people) || 1);
  const days = daysBetween(f.date, f.endDate);
  const estimate = insuranceEstimate(f.to, f.option, days, people, Number(f.oldest) || 0);

  const summary = (): { interest: string; notes: string } => {
    const lines: string[] = [];
    const interest = `Insurance: ${label(INSURANCE_REGIONS, f.to)}`;
    lines.push(`Plan: ${label(INSURANCE_PLANS, f.option)}`, `Travel ${f.date} to ${f.endDate} (${days} days)`, `Travellers: ${people}, eldest ${f.oldest}`);
    if (estimate) lines.push(`Estimate shown to customer: ${rupees(estimate * 100)}`);
    if (f.notes.trim()) lines.push(`Note: ${f.notes.trim()}`);
    return { interest: interest.slice(0, 100), notes: lines.join("\n").slice(0, 1000) };
  };

  const send = useMutation({
    mutationFn: () => {
      const { interest, notes } = summary();
      return api<{ reference?: string }>("leads", {
        method: "POST",
        body: {
          phone: f.phone.trim(),
          name: cleanCallbackName(f.name) || undefined,
          email: f.email.trim() || undefined,
          source: "SERVICE_ENQUIRY",
          destinationInterest: interest,
          productType: "SERVICE",
          productId: "insurance",
          productTitle: meta.title,
          travelFrom: /^\d{4}-\d{2}-\d{2}$/.test(f.date) ? f.date : undefined,
          travelTo: /^\d{4}-\d{2}-\d{2}$/.test(f.endDate) ? f.endDate : undefined,
          travellers: Math.min(people, 100),
          notes,
          consent,
          idempotencyKey,
          website: f.website || undefined,
        },
      }).then((r) => {
        track("lead_submit", { source: "SERVICE_ENQUIRY", service: "insurance" });
        return r;
      });
    },
  });

  if (send.isSuccess) {
    return (
      <Card className="space-y-2 p-6 text-center">
        <p className="text-3xl" aria-hidden>
          ✅
        </p>
        <h2 className="text-xl font-bold">Request received</h2>
        <p className="text-sm text-muted">A consultant will call you on {f.phone} with availability and the final fare for your {meta.title.toLowerCase()} request.</p>
        {send.data?.reference && (
          <p className="text-sm">
            Your request reference: <strong className="font-mono">{send.data.reference}</strong>
          </p>
        )}
      </Card>
    );
  }

  const dateError =
    f.date && f.endDate && daysBetween(f.date, f.endDate) === 0 ? "The end date must be on or after the start date." : undefined;

  return (
    <Card className="p-6">
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (dateError) return;
          const next = { name: cleanCallbackName(f.name) ? callbackNameError(f.name) : undefined, phone: callbackPhoneError(f.phone), email: callbackEmailError(f.email) };
          setErrors(next);
          if (!Object.values(next).some(Boolean)) send.mutate();
        }}
      >
        <Field label="Where are you travelling?">
          <Select value={f.to} onChange={set("to")}>
            {INSURANCE_REGIONS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </Select>
        </Field>


        <Field label="Trip starts">
          <Input type="date" required min={today()} value={f.date} onChange={set("date")} />
        </Field>
        <Field label="Trip ends" error={dateError}>
          <Input type="date" required min={f.date || today()} value={f.endDate} onChange={set("endDate")} />
        </Field>

        <Field label="Plan" hint={INSURANCE_PLANS.find((p) => p.id === f.option)?.cover}>
          <Select value={f.option} onChange={set("option")}>
            {INSURANCE_PLANS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Number of travellers">
          <NumberInput min={1} max={100} required value={people} onValueChange={(n) => setF((s) => ({ ...s, people: String(n) }))} />
        </Field>
        <Field label="Age of the eldest traveller">
          <NumberInput min={0} max={99} required value={Number(f.oldest) || 0} onValueChange={(n) => setF((s) => ({ ...s, oldest: String(n) }))} />
        </Field>

        <Field label="Your name" error={errors.name}>
          <Input value={f.name} onChange={set("name")} autoComplete="name" maxLength={80} aria-invalid={!!errors.name} />
        </Field>
        <Field label="Mobile number" error={errors.phone}>
          <CallbackPhoneInput value={(f.phone || undefined) as Value | undefined} onChange={(value) => { setF((s) => ({ ...s, phone: value ?? "" })); setErrors((current) => ({ ...current, phone: undefined })); }} onBlur={() => setErrors((current) => ({ ...current, phone: callbackPhoneError(f.phone) }))} invalid={!!errors.phone} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Email (optional)" error={errors.email}>
            <Input type="email" value={f.email} onChange={set("email")} autoComplete="email" aria-invalid={!!errors.email} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Anything else we should know?">
            <Textarea value={f.notes} onChange={set("notes")} maxLength={300} />
          </Field>
        </div>
        {/* Honeypot: hidden from people, bots fill it. */}
        <input tabIndex={-1} autoComplete="off" aria-hidden className="sr-only" name="website" value={f.website} onChange={set("website")} />


        {estimate > 0 && (
          <div className="rounded-xl bg-primary-soft p-4 text-sm sm:col-span-2">
            <p>
              Estimated premium: <strong className="text-lg">about {rupees(estimate * 100)}</strong>
            </p>
            <p className="mt-1 text-muted">
              {`For ${people} traveller${people === 1 ? "" : "s"}, ${days} day${days === 1 ? "" : "s"}. The final premium depends on the insurer and medical declarations.`}
            </p>
          </div>
        )}

        <div className="space-y-3 sm:col-span-2">
          <label className="flex items-start gap-2 text-sm text-muted">
            <input type="checkbox" required checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1" />
            <span>I agree that Raah may call, WhatsApp, SMS or email me about this request.</span>
          </label>
          {send.error && <Alert>{errorText(send.error)}</Alert>}
          <Button type="submit" className="w-full" loading={send.isPending}>
            Request a quote
          </Button>
        </div>
      </form>
    </Card>
  );
}
