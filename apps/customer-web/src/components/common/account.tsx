"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ChangeEvent } from "react";
import { BillingProfile, NotificationPrefs, PrivacyChoices } from "@/components/common/account-extras";
import { CountrySelect } from "@/components/common/country-select";
import { dobError } from "@/components/common/travel-form-validation";
import { Alert, Button, Card, Field, Input, Loading, Select } from "@/components/ui/kit";
import { DEFAULT_COUNTRY } from "@/lib/countries";
import { useSession } from "@/hooks/use-session";
import { api, errorText } from "@/lib/api";
import { date, dateTime, realName, rupees } from "@/lib/format";
import type { Me, Traveller } from "@/types/api";
import { accountCountryError, accountEmailError, accountNameError, accountPhoneError, cleanAccountText, duplicateTravellerError, giftCardCodeError, profileInputEdit, sanitiseProfileEmailInput, sanitiseProfileNameInput } from "./account-validation";

function ProfileForm({ user, refresh }: { user: Me; refresh: () => void }) {
  const [name, setName] = useState(realName(user.name));
  const [email, setEmail] = useState(sanitiseProfileEmailInput(user.email ?? ""));
  const [country, setCountry] = useState(user.country ?? DEFAULT_COUNTRY);
  const [errors, setErrors] = useState<{ name?: string; email?: string; phone?: string; country?: string }>({});
  const save = useMutation({ mutationFn: () => api("me", { method: "PUT", body: { name: cleanAccountText(name), email: email.trim(), country } }), onSuccess: refresh });
  const restrictedChange = (field: "name" | "email", sanitise: (text: string) => string, setValue: (value: string) => void) => (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const edit = profileInputEdit(input.value, input.selectionStart, sanitise);
    setValue(edit.value);
    setErrors((current) => ({ ...current, [field]: undefined }));
    if (edit.value !== input.value || edit.caret !== input.selectionStart) requestAnimationFrame(() => {
      if (input.isConnected) input.setSelectionRange(edit.caret, edit.caret);
    });
  };
  const submit = () => {
    const next = { name: accountNameError(name), email: accountEmailError(email), phone: accountPhoneError(user.phone), country: accountCountryError(country) };
    setErrors(next);
    if (!Object.values(next).some(Boolean) && !save.isPending) save.mutate();
  };
  return (
    <Card className="space-y-4 p-5">
      <h2 className="text-lg font-bold">Profile</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" error={errors.name}>
          <Input value={name} onChange={restrictedChange("name", sanitiseProfileNameInput, setName)} onBlur={() => setErrors((current) => ({ ...current, name: accountNameError(name) }))} autoComplete="name" maxLength={100} aria-invalid={!!errors.name} />
        </Field>
        <Field label="Email" error={errors.email}>
          <Input type="text" inputMode="email" value={email} onChange={restrictedChange("email", sanitiseProfileEmailInput, setEmail)} onBlur={() => setErrors((current) => ({ ...current, email: accountEmailError(email) }))} autoComplete="email" maxLength={254} aria-invalid={!!errors.email} />
        </Field>
        <Field label="Mobile" hint="Your sign-in number cannot be changed here." error={errors.phone}>
          <Input value={user.phone ?? ""} disabled />
        </Field>
        <Field label="Country" hint="Prices show in your country's currency unless you pick another." error={errors.country}>
          <CountrySelect value={country} onChange={(value) => { setCountry(value); setErrors((current) => ({ ...current, country: undefined })); }} />
        </Field>
      </div>
      {save.error && <Alert>{errorText(save.error)}</Alert>}
      {save.isSuccess && <Alert tone="success">Saved.</Alert>}
      <Button loading={save.isPending} onClick={submit}>
        Save changes
      </Button>
    </Card>
  );
}

function Profile() {
  const { user, loading, refresh } = useSession();
  if (loading || !user) return <Loading className="h-40" />;
  // Seeded once from the signed-in user; keying it on the saved values would remount it (and drop "Saved.") after every save.
  return <ProfileForm key={user.id} user={user} refresh={refresh} />;
}

function Travellers() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["travellers"], queryFn: () => api<Traveller[]>("me/travellers") });
  const [form, setForm] = useState({ firstName: "", lastName: "", dob: "", gender: "", nationality: "IN", passportNumber: "", passportExpiry: "" });
  const [errors, setErrors] = useState<{ firstName?: string; lastName?: string; dob?: string; duplicate?: string }>({});
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setErrors((current) => ({ ...current, [k]: undefined, duplicate: undefined }));
  };
  const add = useMutation({
    mutationFn: () =>
      api("me/travellers", {
        method: "POST",
        body: { firstName: cleanAccountText(form.firstName), lastName: cleanAccountText(form.lastName), dob: form.dob, gender: form.gender || undefined, nationality: form.nationality || undefined, passportNumber: form.passportNumber || undefined, passportExpiry: form.passportExpiry || undefined, isPrimary: (q.data?.length ?? 0) === 0 },
      }),
    onSuccess: () => {
      setForm({ firstName: "", lastName: "", dob: "", gender: "", nationality: "IN", passportNumber: "", passportExpiry: "" });
      qc.invalidateQueries({ queryKey: ["travellers"] });
    },
  });
  const del = useMutation({ mutationFn: (id: string) => api(`me/travellers/${id}`, { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["travellers"] }) });

  return (
    <Card className="space-y-4 p-5">
      <h2 className="text-lg font-bold">Saved travellers</h2>
      <p className="text-sm text-muted">Save the people you travel with so checkout is one tap.</p>
      {q.isLoading ? (
        <Loading className="h-16" />
      ) : (
        <ul className="divide-y divide-border">
          {q.data?.map((t) => (
            <li key={t.id} className="flex items-center justify-between py-2 text-sm">
              <span>
                {t.firstName} {t.lastName} <span className="text-muted">· born {date(t.dob)}{t.passportLast4 ? ` · passport ••${t.passportLast4}` : ""}</span>
              </span>
              <button className="text-danger hover:underline" onClick={() => del.mutate(t.id)}>
                Remove
              </button>
            </li>
          ))}
          {q.data?.length === 0 && <li className="py-2 text-sm text-muted">No saved travellers yet.</li>}
        </ul>
      )}
      <form
        className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          const next = { firstName: accountNameError(form.firstName, "First name"), lastName: accountNameError(form.lastName, "Last name"), dob: dobError(form.dob), duplicate: duplicateTravellerError(q.data, form) };
          setErrors(next);
          if (!Object.values(next).some(Boolean) && !add.isPending) add.mutate();
        }}
      >
        <Field label="First name" error={errors.firstName}>
          <Input required value={form.firstName} onChange={set("firstName")} maxLength={100} aria-invalid={!!errors.firstName} />
        </Field>
        <Field label="Last name" error={errors.lastName}>
          <Input required value={form.lastName} onChange={set("lastName")} maxLength={100} aria-invalid={!!errors.lastName} />
        </Field>
        <Field label="Date of birth" error={errors.dob}>
          <Input type="date" required aria-invalid={!!errors.dob} value={form.dob} onChange={set("dob")} max={new Date().toISOString().slice(0, 10)} />
        </Field>
        <Field label="Gender">
          <Select value={form.gender} onChange={set("gender")}>
            <option value="">Prefer not to say</option>
            <option value="F">Female</option>
            <option value="M">Male</option>
            <option value="X">Other</option>
          </Select>
        </Field>
        <div className="sm:col-span-2">
          {errors.duplicate && <div className="mb-3"><Alert>{errors.duplicate}</Alert></div>}
          {add.error && <div className="mb-3"><Alert>{errorText(add.error)}</Alert></div>}
          <Button type="submit" loading={add.isPending}>
            Add traveller
          </Button>
        </div>
      </form>
    </Card>
  );
}

function Wallet() {
  const qc = useQueryClient();
  const w = useQuery({ queryKey: ["wallet"], queryFn: () => api<{ balancePaise: number; history: Array<{ at: string; type: string; description: string | null; amountPaise: number }> }>("me/wallet") });
  const ref = useQuery({ queryKey: ["referral"], queryFn: () => api<{ code: string; invited: number; rewardedCount: number; earnedPaise: number; rewardPaise: number }>("me/referral") });
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string>();
  const redeem = useMutation({ mutationFn: () => api("me/wallet/gift-cards/redeem", { method: "POST", body: { code: code.trim().toUpperCase() }, idempotent: true }), onSuccess: () => { setCode(""); setCodeError(undefined); qc.invalidateQueries({ queryKey: ["wallet"] }); } });
  return (
    <Card className="space-y-4 p-5">
      <h2 className="text-lg font-bold">Wallet and rewards</h2>
      {w.isLoading ? (
        <Loading className="h-16" />
      ) : (
        <>
          <p className="text-3xl font-bold">{rupees(w.data?.balancePaise ?? 0)}</p>
          <ul className="max-h-48 space-y-1 overflow-y-auto text-sm">
            {w.data?.history.map((h, i) => (
              <li key={i} className="flex justify-between">
                <span className="text-muted">
                  {dateTime(h.at)} · {h.description ?? h.type}
                </span>
                <span className={h.amountPaise >= 0 ? "text-success" : ""}>{rupees(h.amountPaise)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <form
        className="flex gap-2 border-t border-border pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          const next = giftCardCodeError(code);
          setCodeError(next);
          if (!next && !redeem.isPending) redeem.mutate();
        }}
      >
        <div className="min-w-0 flex-1"><Input aria-label="Gift card code" placeholder="Gift card code" value={code} onChange={(e) => { setCode(e.target.value); setCodeError(undefined); }} aria-invalid={!!codeError} />{codeError && <p className="mt-1 text-xs text-danger" role="alert">{codeError}</p>}</div>
        <Button type="submit" variant="secondary" loading={redeem.isPending} disabled={redeem.isPending}>
          Redeem
        </Button>
      </form>
      {redeem.error && <Alert>{errorText(redeem.error)}</Alert>}
      {redeem.isSuccess && <Alert tone="success">Gift card added to your wallet.</Alert>}
      {ref.data && (
        <p className="border-t border-border pt-4 text-sm">
          Share your code <strong className="font-mono">{ref.data.code}</strong>. When a friend completes their first trip you both get {rupees(ref.data.rewardPaise)}. {ref.data.invited} invited, {ref.data.rewardedCount} rewarded.
        </p>
      )}
    </Card>
  );
}

export function Account() {
  return (
    <div className="space-y-6">
      <Profile />
      <Travellers />
      <Wallet />
      <BillingProfile />
      <NotificationPrefs />
      <PrivacyChoices />
    </div>
  );
}
