"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, Laptop, LogOut, ShieldCheck, Trash2 } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Avatar } from "@/components/ui/avatar";
import { PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, LinkButton, Select, Skeleton } from "@/components/ui/kit";
import { useGuardedEdit } from "@/hooks/use-guarded-edit";
import { normaliseSearch } from "@/lib/admin-input-validation";
import { blockedPhone, blockedProfileName, localeError, PROFILE_LOCALES, passwordErrors, type ProfileErrors, phoneError, profileErrors, profileNameError } from "@/lib/admin-settings-validation";
import { api, errorText } from "@/lib/api";
import { dateTime, statusLabel } from "@/lib/format";
import { uploadAsset } from "@/lib/upload";

interface Profile {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  roles: string[];
  status: string;
  locale: string;
  avatarUrl: string | null;
  createdAt: string;
  totpEnabled: boolean;
  ipAllowlist: string[];
  lastSignInAt: string | null;
  lastSignInIp: string | null;
}

interface DeviceSession {
  id: string;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  current: boolean;
}

const PHOTO_TYPES = "image/jpeg,image/png,image/webp";
const PHOTO_MAX_MB = 5;

/** "Chrome on Windows" from a raw user-agent; falls back to the raw string. */
function deviceName(ua: string | null): string {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : null;
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : null;
  return browser && os ? `${browser} on ${os}` : browser ?? os ?? ua.slice(0, 40);
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <Card className="space-y-4 p-5">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
      </div>
      {children}
    </Card>
  );
}

export default function ProfilePage() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["staff-profile"], queryFn: () => api<Profile>("auth/staff/profile") });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["staff-profile"] });
    qc.invalidateQueries({ queryKey: ["session"] });
  };

  if (me.isLoading) return <Skeleton className="h-96" />;
  if (me.error || !me.data) return <Alert>{errorText(me.error)}</Alert>;
  const p = me.data;
  const name = p.name ?? p.email ?? "Staff";

  return (
    <div className="space-y-6">
      <PageHeader title="My profile" subtitle="Your details, password and the devices signed in to your account." />

      <Card className="flex flex-wrap items-center gap-5 p-5">
        <PhotoControls name={name} url={p.avatarUrl} onChanged={refresh} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xl font-bold">{name}</p>
          {p.email && <p className="truncate text-sm text-muted">{p.email}</p>}
          <p className="mt-2 flex flex-wrap gap-1.5">
            {p.roles.map((r) => (
              <Badge key={r} tone="info">{statusLabel(r)}</Badge>
            ))}
            <Badge tone={p.status === "ACTIVE" ? "success" : "danger"}>{statusLabel(p.status)}</Badge>
          </p>
        </div>
        <dl className="grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
          <dt className="text-muted">Member since</dt>
          <dd className="font-medium">{dateTime(p.createdAt)}</dd>
          <dt className="text-muted">Last sign-in</dt>
          <dd className="font-medium">{p.lastSignInAt ? `${dateTime(p.lastSignInAt)}${p.lastSignInIp ? ` · ${p.lastSignInIp}` : ""}` : "-"}</dd>
        </dl>
      </Card>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <DetailsForm p={p} onSaved={refresh} />
        <PasswordForm />
        <TwoFactorPanel p={p} onChanged={refresh} />
        <Sessions />
        {(p.roles.includes("ADMIN") || p.roles.includes("SUPER_ADMIN")) && <WhatsAppLink />}
      </div>
    </div>
  );
}

interface WhatsAppStatus {
  provider: string;
  state?: "connecting" | "needs-qr" | "open" | "offline";
  qrDataUrl?: string;
  me?: string;
  updatedAt?: string;
}

/** Links the WhatsApp number that sends login OTPs (temporary Baileys sender): scan the QR from the phone. Admin only. */
function WhatsAppLink() {
  const st = useQuery({ queryKey: ["whatsapp-status"], queryFn: () => api<WhatsAppStatus>("admin/whatsapp/status"), refetchInterval: 4000 });
  const d = st.data;
  if (!d || d.provider === undefined) return st.error ? <Alert>{errorText(st.error)}</Alert> : null;
  if (d.provider !== "baileys") {
    return (
      <Section title="WhatsApp connection" hint="Login codes are sent through the official WhatsApp API or SMS. QR linking is only used when WHATSAPP_PROVIDER=baileys.">
        <Badge tone="neutral">Provider: {d.provider}</Badge>
      </Section>
    );
  }
  const state = d.state ?? "offline";
  return (
    <Section title="WhatsApp connection" hint="The number that sends login codes. On the phone: WhatsApp → Settings → Linked devices → Link a device, then scan the code.">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={state === "open" ? "success" : state === "needs-qr" ? "warning" : state === "offline" ? "danger" : "info"}>
          {state === "open" ? "Connected" : state === "needs-qr" ? "Waiting for scan" : state === "offline" ? "Worker offline" : "Connecting…"}
        </Badge>
        {state === "open" && d.me && <span className="text-sm text-muted">Sending from +{d.me}</span>}
      </div>
      {state === "needs-qr" && d.qrDataUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={d.qrDataUrl} alt="WhatsApp link QR code" width={280} height={280} className="rounded-xl border border-border bg-white" />
      )}
      {state === "offline" && <Alert tone="warning">The background worker is not reporting. Start it (or check REDIS_URL), then this page will update by itself.</Alert>}
      <p className="text-xs text-muted">Unofficial, temporary link: WhatsApp can disconnect or ban the number. The code refreshes automatically.</p>
    </Section>
  );
}

/** Photo with Upload/Change and Remove. The file goes through the media pipeline, then is attached to the account. */
function PhotoControls({ name, url, onChanged }: { name: string; url: string | null; onChanged: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const done = () => {
    setProgress(null);
    onChanged();
  };
  const upload = useMutation({
    mutationFn: async (file: File) => {
      setProblem(null);
      if (file.size > PHOTO_MAX_MB * 1024 * 1024) throw new Error(`Choose a photo under ${PHOTO_MAX_MB} MB.`);
      const asset = await uploadAsset(file, "PROFILE_PHOTO", { alt: "Profile photo", onProgress: setProgress });
      if (asset.status !== "READY") throw new Error("That file could not be used as a photo. Try a JPG, PNG or WebP image.");
      await api("auth/staff/profile/avatar", { method: "PUT", body: { assetId: asset.assetId } });
    },
    onSuccess: done,
    onError: (e) => {
      setProgress(null);
      setProblem(e instanceof Error ? e.message : errorText(e));
    },
  });
  const remove = useMutation({ mutationFn: () => api("auth/staff/profile/avatar", { method: "DELETE" }), onSuccess: done, onError: (e) => setProblem(errorText(e)) });
  const busy = upload.isPending || remove.isPending;

  return (
    <div className="flex flex-col items-center gap-2">
      <Avatar name={name} src={url} className="size-24 text-3xl" />
      <input ref={input} type="file" accept={PHOTO_TYPES} hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload.mutate(f); }} />
      <div className="flex gap-2">
        <Button type="button" variant="secondary" loading={upload.isPending} disabled={busy} onClick={() => input.current?.click()}>
          <Camera className="size-4" aria-hidden /> {upload.isPending && progress !== null ? `${progress}%` : url ? "Change" : "Upload photo"}
        </Button>
        {url && (
          <Button type="button" variant="ghost" loading={remove.isPending} disabled={busy} onClick={() => remove.mutate()} aria-label="Remove photo">
            <Trash2 className="size-4" aria-hidden /> Remove
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">JPG, PNG or WebP, up to {PHOTO_MAX_MB} MB</p>
      {problem && <p role="alert" className="max-w-52 text-center text-xs text-danger">{problem}</p>}
    </div>
  );
}

function DetailsForm({ p, onSaved }: { p: Profile; onSaved: () => void }) {
  const [f, setF] = useState({ name: p.name ?? "", phone: p.phone ?? "", locale: p.locale });
  const [errors, setErrors] = useState<ProfileErrors>({});
  const guarded = useGuardedEdit();
  const save = useMutation({ mutationFn: (v: typeof f) => api("auth/staff/profile", { method: "PUT", body: { name: v.name, phone: v.phone || undefined, locale: v.locale } }), onSuccess: onSaved });
  return (
    <Section title="Personal details" hint="Shown to your teammates in the inbox, audit log and assignments.">
      <form
        className="space-y-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (save.isPending) return;
          const next = { ...f, name: normaliseSearch(f.name), phone: f.phone.trim() };
          const found = profileErrors(next);
          setF(next);
          setErrors(found);
          if (Object.values(found).some(Boolean)) {
            save.reset();
            return;
          }
          save.mutate(next);
        }}
      >
        <Field label="Full name" error={errors.name}>
          <Input
            required
            minLength={2}
            value={f.name}
            aria-invalid={!!errors.name}
            onChange={(e) => {
              const next = guarded(e, f.name, blockedProfileName);
              setF((s) => ({ ...s, name: next.value }));
              setErrors((current) => ({ ...current, name: next.error }));
            }}
            onBlur={() => {
              const name = normaliseSearch(f.name);
              setF((s) => ({ ...s, name }));
              setErrors((current) => ({ ...current, name: profileNameError(name) }));
            }}
          />
        </Field>
        <Field label="Sign-in email" hint="Changing the email is done by an administrator from Staff.">
          <Input value={p.email ?? ""} disabled />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Phone" error={errors.phone}>
            <Input
              type="tel"
              value={f.phone}
              aria-invalid={!!errors.phone}
              onChange={(e) => {
                const next = guarded(e, f.phone, blockedPhone);
                setF((s) => ({ ...s, phone: next.value }));
                setErrors((current) => ({ ...current, phone: next.error }));
              }}
              onBlur={() => {
                const phone = f.phone.trim();
                setF((s) => ({ ...s, phone }));
                setErrors((current) => ({ ...current, phone: phoneError(phone) }));
              }}
            />
          </Field>
          <Field label="Language" error={errors.locale}>
            <Select
              value={f.locale}
              aria-invalid={!!errors.locale}
              onChange={(e) => {
                // Only the listed languages can be chosen: anything else is refused and the language stays as it was.
                const error = localeError(e.target.value);
                if (!error) setF((s) => ({ ...s, locale: e.target.value }));
                setErrors((current) => ({ ...current, locale: error }));
              }}
            >
              {!(PROFILE_LOCALES as readonly string[]).includes(f.locale) && <option value={f.locale} disabled>Choose a language</option>}
              <option value="en">English</option>
              <option value="hi">हिन्दी</option>
            </Select>
          </Field>
        </div>
        {save.error && <Alert>{errorText(save.error)}</Alert>}
        {save.isSuccess && <Alert tone="success">Profile saved.</Alert>}
        <Button type="submit" loading={save.isPending}>Save changes</Button>
      </form>
    </Section>
  );
}

function PasswordForm() {
  const [f, setF] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  // A field's error appears once it has been left or the form was submitted, then follows what is typed. Passwords are only ever compared and counted, never changed.
  const [revealed, setRevealed] = useState({ currentPassword: false, newPassword: false, confirm: false });
  const found = passwordErrors(f);
  const shown = {
    currentPassword: revealed.currentPassword ? found.currentPassword : undefined,
    newPassword: revealed.newPassword ? found.newPassword : undefined,
    confirm: revealed.confirm || f.confirm !== "" ? found.confirm : undefined,
  };
  const reveal = (k: keyof typeof revealed) => () => setRevealed((r) => ({ ...r, [k]: true }));
  const change = useMutation({
    mutationFn: () => api("auth/staff/password", { method: "POST", body: { currentPassword: f.currentPassword, newPassword: f.newPassword } }),
    onSuccess: () => {
      setF({ currentPassword: "", newPassword: "", confirm: "" });
      setRevealed({ currentPassword: false, newPassword: false, confirm: false });
    },
  });
  return (
    <Section title="Change password" hint="At least 12 characters. Every other device is signed out when you change it.">
      <form
        className="space-y-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (change.isPending) return;
          setRevealed({ currentPassword: true, newPassword: true, confirm: true });
          if (Object.values(found).some(Boolean)) {
            change.reset();
            return;
          }
          change.mutate();
        }}
      >
        <Field label="Current password" error={shown.currentPassword}>
          <Input type="password" required autoComplete="current-password" value={f.currentPassword} aria-invalid={!!shown.currentPassword} onChange={(e) => setF({ ...f, currentPassword: e.target.value })} onBlur={reveal("currentPassword")} />
        </Field>
        <Field label="New password" error={shown.newPassword}>
          <Input type="password" required minLength={12} autoComplete="new-password" value={f.newPassword} aria-invalid={!!shown.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} onBlur={reveal("newPassword")} />
        </Field>
        <Field label="Confirm new password" error={shown.confirm}>
          <Input type="password" required autoComplete="new-password" value={f.confirm} aria-invalid={!!shown.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} onBlur={reveal("confirm")} />
        </Field>
        {change.error && <Alert>{errorText(change.error)}</Alert>}
        {change.isSuccess && <Alert tone="success">Password changed. Other devices have been signed out.</Alert>}
        <Button type="submit" loading={change.isPending}>Update password</Button>
      </form>
    </Section>
  );
}

function TwoFactorPanel({ p, onChanged }: { p: Profile; onChanged: () => void }) {
  const [f, setF] = useState({ password: "", code: "" });
  const [confirming, setConfirming] = useState(false);
  const off = useMutation({
    mutationFn: () => api("auth/staff/2fa/disable", { method: "POST", body: f }),
    onSuccess: () => { setConfirming(false); setF({ password: "", code: "" }); onChanged(); },
  });
  return (
    <Section title="Two-factor authentication" hint="A code from your authenticator app is asked for at every sign-in.">
      <p className="flex items-center gap-2 text-sm">
        <ShieldCheck className={p.totpEnabled ? "size-5 text-success" : "size-5 text-muted"} aria-hidden />
        {p.totpEnabled ? "Two-factor is on." : "Two-factor is off. We recommend turning it on."}
      </p>
      {p.ipAllowlist.length > 0 && <p className="text-sm text-muted">Sign-in is limited to: {p.ipAllowlist.join(", ")}</p>}
      {!confirming ? (
        <div className="flex flex-wrap gap-2">
          <LinkButton href="/security" variant={p.totpEnabled ? "secondary" : "primary"}>{p.totpEnabled ? "Set up a new authenticator" : "Turn on two-factor"}</LinkButton>
          {p.totpEnabled && <Button type="button" variant="danger" onClick={() => setConfirming(true)}>Turn off</Button>}
        </div>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); off.mutate(); }}>
          <Field label="Password">
            <Input type="password" required autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          </Field>
          <Field label="Current 6-digit code">
            <Input inputMode="numeric" required maxLength={6} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/\D/g, "") })} className="w-40 text-center tracking-[0.4em]" />
          </Field>
          {off.error && <Alert>{errorText(off.error)}</Alert>}
          <div className="flex gap-2">
            <Button type="submit" variant="danger" loading={off.isPending} disabled={f.code.length !== 6 || !f.password}>Turn off two-factor</Button>
            <Button type="button" variant="secondary" onClick={() => setConfirming(false)}>Cancel</Button>
          </div>
        </form>
      )}
    </Section>
  );
}

function Sessions() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["staff-sessions"], queryFn: () => api<DeviceSession[]>("auth/staff/sessions") });
  const done = () => qc.invalidateQueries({ queryKey: ["staff-sessions"] });
  const one = useMutation({ mutationFn: (id: string) => api(`auth/staff/sessions/${id}`, { method: "DELETE" }), onSuccess: done });
  const others = useMutation({ mutationFn: () => api("auth/staff/sessions", { method: "DELETE" }), onSuccess: done });
  const rows = list.data ?? [];
  return (
    <Section title="Signed-in devices" hint="If you do not recognise a device, sign it out and change your password.">
      {list.isLoading ? (
        <Skeleton className="h-24" />
      ) : list.error ? (
        <Alert>{errorText(list.error)}</Alert>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-3">
              <Laptop className="size-5 shrink-0 text-muted" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {deviceName(s.userAgent)} {s.current && <Badge tone="success">This device</Badge>}
                </p>
                <p className="truncate text-xs text-muted">{s.ip ?? "Unknown IP"} · signed in {dateTime(s.createdAt)}</p>
              </div>
              {!s.current && (
                <Button type="button" variant="secondary" loading={one.isPending && one.variables === s.id} onClick={() => one.mutate(s.id)}>
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {(one.error || others.error) && <Alert>{errorText(one.error ?? others.error)}</Alert>}
      {rows.some((s) => !s.current) && (
        <Button type="button" variant="secondary" loading={others.isPending} onClick={() => others.mutate()}>
          <LogOut className="size-4" aria-hidden /> Sign out all other devices
        </Button>
      )}
    </Section>
  );
}
