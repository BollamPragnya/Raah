"use client";
import { useRef, useState, type FormEvent } from "react";
import { useGuardedEdit } from "@/hooks/use-guarded-edit";
import { normaliseSearch } from "@/lib/admin-input-validation";
import { blockedDestination, blockedLeadEmail, blockedLeadName, blockedLeadPhone, consentError, destinationError, type LeadErrors, leadEmailError, leadFormErrors, leadNameError, leadPhoneError, leadRequest } from "@/lib/admin-lead-validation";

type Request = ReturnType<typeof leadRequest>;

/**
 * The New lead form. The fields, labels and request are as they were: what is new is that each field refuses characters it
 * can never hold, says what is wrong beside the field, and nothing is sent until every field is valid.
 */
export function NewLeadForm({ saving, error, onSubmit }: { saving: boolean; error: string; onSubmit: (request: Request) => Promise<void> | void }) {
  const [f, setF] = useState({ name: "", phone: "", email: "", destination: "", consent: false });
  const [errors, setErrors] = useState<LeadErrors>({});
  const guarded = useGuardedEdit();
  const sending = useRef(false);

  const text = (key: "name" | "phone" | "email" | "destination", blocked: (t: string) => string | undefined) => (e: Parameters<typeof guarded>[0]) => {
    const next = guarded(e, f[key], blocked);
    setF((s) => ({ ...s, [key]: next.value }));
    setErrors((current) => ({ ...current, [key]: next.error }));
  };
  const leave = (key: "name" | "phone" | "email" | "destination", tidy: (v: string) => string, check: (v: string) => string | undefined) => () => {
    const value = tidy(f[key]);
    setF((s) => ({ ...s, [key]: value }));
    setErrors((current) => ({ ...current, [key]: check(value) }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (sending.current || saving) return;
    const next = { ...f, name: normaliseSearch(f.name), phone: f.phone.trim(), email: f.email.trim(), destination: normaliseSearch(f.destination) };
    const found = leadFormErrors(next);
    setF(next);
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    sending.current = true;
    try {
      await onSubmit(leadRequest(next));
    } finally {
      sending.current = false;
    }
  }

  const fail = (message?: string) => (message ? <small className="leads-field-error">{message}</small> : null);
  return (
    <form noValidate onSubmit={submit}>
      <label>
        Name
        <input name="name" required autoFocus value={f.name} aria-invalid={!!errors.name} onChange={text("name", blockedLeadName)} onBlur={leave("name", normaliseSearch, leadNameError)} />
        {fail(errors.name)}
      </label>
      <label>
        Phone
        <input name="phone" type="tel" required value={f.phone} aria-invalid={!!errors.phone} onChange={text("phone", blockedLeadPhone)} onBlur={leave("phone", (v) => v.trim(), leadPhoneError)} />
        {fail(errors.phone)}
      </label>
      <label>
        Email
        <input name="email" type="text" inputMode="email" autoComplete="off" spellCheck={false} value={f.email} aria-invalid={!!errors.email} onChange={text("email", blockedLeadEmail)} onBlur={leave("email", (v) => v.trim(), leadEmailError)} />
        {fail(errors.email)}
      </label>
      <label>
        Destination or enquiry
        <input name="destination" value={f.destination} aria-invalid={!!errors.destination} onChange={text("destination", blockedDestination)} onBlur={leave("destination", normaliseSearch, destinationError)} />
        {fail(errors.destination)}
      </label>
      <label className="leads-consent">
        <input
          type="checkbox"
          required
          checked={f.consent}
          aria-invalid={!!errors.consent}
          onChange={(e) => {
            setF((s) => ({ ...s, consent: e.target.checked }));
            setErrors((current) => ({ ...current, consent: consentError(e.target.checked) }));
          }}
        />
        Customer agreed to be contacted about this enquiry.
      </label>
      {fail(errors.consent)}
      {error && <p role="alert">{error}</p>}
      <button className="leads-primary" disabled={saving}>{saving ? "Saving…" : "Create lead"}</button>
    </form>
  );
}
