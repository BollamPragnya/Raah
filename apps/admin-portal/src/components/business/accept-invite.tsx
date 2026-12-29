"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowRight, Download, Lock, MailCheck, ShieldCheck, TriangleAlert, UserRound } from "lucide-react";
import { useState } from "react";
import { Alert, Button, Field, Input, Skeleton, Spinner } from "@/components/ui/kit";
import { toast } from "@/components/ui/toast";
import { PasswordInput } from "@/components/ui/password-input";
import { api, errorText } from "@/lib/api";

interface Preview { businessName: string; email: string | null; name: string | null; role: string; needsPassword: boolean; requiresAgreement: boolean; agreements: Array<{ id: string; title: string; version: string; summary: string | null }> }

const ROLE: Record<string, string> = { OWNER: "owner", ADMIN: "admin", BRANCH_MANAGER: "branch manager", AGENT: "travel agent", FINANCE_MANAGER: "finance manager", CRM_MANAGER: "CRM manager" };

export function AcceptInvite({ token }: { token: string }) {
  const preview = useQuery({ queryKey: ["invite-preview", token], enabled: Boolean(token), retry: false, queryFn: () => api<Preview>("tenant-invites/preview", { method: "POST", body: { token } }) });
  if (!token) return <Problem title="This invitation link is incomplete" text="Open the link from your invitation email again." />;
  if (preview.isLoading) return <div className="space-y-4 p-6 sm:p-10"><Skeleton className="h-16" /><Skeleton className="h-12" /><Skeleton className="h-12" /><Skeleton className="h-32" /></div>;
  if (preview.isError || !preview.data) return <Problem title="Invitation not valid" text={errorText(preview.error)} hint="Ask the person who invited you to send a new invitation. If you have already set up your account, sign in instead." />;
  return <InviteForm token={token} info={preview.data} />;
}

function Problem({ title, text, hint }: { title: string; text: string; hint?: string }) {
  return (
    <div className="flex h-full flex-col justify-center p-6 sm:p-10 lg:py-16">
      <div className="mx-auto w-full max-w-md space-y-5 text-center">
        <span className="mx-auto grid size-16 place-items-center rounded-2xl bg-[var(--invite-soft)] text-[var(--invite)]"><TriangleAlert className="size-8" aria-hidden /></span>
        <h1 className="text-[28px] font-extrabold leading-tight tracking-tight">{title}</h1>
        <p className="text-[15px] text-muted">{text}</p>
        {hint && <p className="text-sm text-muted">{hint}</p>}
        <a href="/business-login" className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[var(--invite)] to-[var(--invite-dark)] px-7 text-sm font-bold text-white shadow-[0_10px_24px_-10px_var(--invite)] transition hover:brightness-110">Go to sign in<ArrowRight className="size-4" aria-hidden /></a>
      </div>
    </div>
  );
}

function InviteForm({ token, info }: { token: string; info: Preview }) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [agree, setAgree] = useState(false);
  const [typedName, setTypedName] = useState("");
  const docs = info.agreements ?? [];
  const download = async (id: string, title: string) => {
    try {
      const res = await fetch("/api/bff/tenant-invites/agreement-file", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, agreementId: id }) });
      if (!res.ok) throw new Error("The agreement could not be downloaded. Try again.");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `${title}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Download failed");
    }
  };
  const accept = useMutation({
    mutationFn: () => api("tenant-invites/accept", { method: "POST", body: { token, password: info.needsPassword ? password : undefined, acceptAgreement: agree, typedName: docs.length ? typedName.trim() : undefined } }),
    onSuccess: () => window.location.assign(`/business-login?email=${encodeURIComponent(info.email ?? "")}`),
  });
  const mismatch = info.needsPassword && again.length > 0 && again !== password;
  const ready = (!info.needsPassword || (password.length >= 12 && again === password)) && (!info.requiresAgreement || agree) && (!docs.length || typedName.trim().length >= 2);

  const score = strength(password);
  const hasAgreement = docs.length > 0 || info.requiresAgreement;
  return (
    <form className="flex h-full flex-col" onSubmit={(e) => { e.preventDefault(); accept.mutate(); }}>
      <div className="space-y-7 p-6 sm:p-10">
        <header className="flex items-center gap-4">
          <span className="grid size-16 shrink-0 place-items-center rounded-2xl bg-[var(--invite-soft)] text-[var(--invite)]"><MailCheck className="size-8" aria-hidden /></span>
          <div className="min-w-0">
            <h1 className="text-[30px] font-extrabold leading-tight tracking-tight">{info.needsPassword ? "Set up your account" : "Join the team"}</h1>
            <p className="mt-1 text-[15px] text-muted">You are joining <strong className="text-foreground">{info.businessName}</strong> as {ROLE[info.role] ?? info.role.toLowerCase()}.</p>
            {info.email && <p className="mt-0.5 truncate text-sm text-muted" title={info.email}>Sign-in email: <span className="font-semibold text-foreground">{info.email}</span></p>}
          </div>
        </header>

        {info.needsPassword ? (
          <section className="space-y-4">
            <SectionTitle title="Create your password" hint="At least 12 characters. You will sign in with your email and this password." />
            <div className="grid gap-4">
              <Field label="Password"><span className="relative block"><Lock className="pointer-events-none absolute left-3.5 top-1/2 z-10 size-[18px] -translate-y-1/2 text-muted" aria-hidden /><PasswordInput required minLength={12} autoComplete="new-password" placeholder="Enter password" className="pl-11" value={password} onChange={(e) => setPassword(e.target.value)} /></span></Field>
              <Field label="Repeat password" error={mismatch ? "The passwords do not match" : undefined}><span className="relative block"><Lock className="pointer-events-none absolute left-3.5 top-1/2 z-10 size-[18px] -translate-y-1/2 text-muted" aria-hidden /><PasswordInput required autoComplete="new-password" placeholder="Confirm password" className="pl-11" value={again} onChange={(e) => setAgain(e.target.value)} /></span></Field>
            </div>
            {password.length > 0 && (
              <div className="flex items-center gap-3" aria-live="polite">
                <div className="flex flex-1 gap-1.5">{[1, 2, 3, 4].map((k) => <span key={k} className={`h-1.5 flex-1 rounded-full transition-colors ${k <= score ? STRENGTH[score].bar : "bg-border"}`} />)}</div>
                <p className={`w-28 shrink-0 text-right text-xs font-semibold ${STRENGTH[score].text}`}>{password.length < 12 ? `${12 - password.length} more needed` : STRENGTH[score].label}</p>
              </div>
            )}
          </section>
        ) : (
          <p className="rounded-2xl bg-[var(--invite-soft)] p-4 text-sm text-[var(--invite-dark)]">You already have an Raah business login, so there is no new password. Accept to add this business to your account.</p>
        )}

        {hasAgreement && (
          <section className="space-y-4">
            <SectionTitle title={docs.length > 1 ? "Read and accept the agreements" : "Read and accept the agreement"} hint="The same PDF is attached to your invitation email." />
            {docs.length > 0 && (
              <ul className="space-y-2.5">
                {docs.map((d) => (
                  <li key={d.id} className="flex items-center gap-4 rounded-2xl border border-border bg-surface-2/60 p-3.5">
                    <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-danger-soft"><span className="rounded bg-danger px-1.5 py-0.5 text-[10px] font-extrabold tracking-wide text-white">PDF</span></span>
                    <span className="min-w-0 flex-1 text-sm"><b className="block truncate text-[15px]">{d.title}</b><span className="text-xs text-muted">Version {d.version.replace(/^v/i, "")} · PDF</span>{d.summary && <small className="mt-1 block text-xs text-muted">{d.summary}</small>}</span>
                    <Button type="button" variant="secondary" onClick={() => void download(d.id, d.title)}><Download className="size-4" aria-hidden />Download</Button>
                  </li>
                ))}
              </ul>
            )}
            {info.requiresAgreement && (
              <label className="flex cursor-pointer items-start gap-3 text-sm">
                <input type="checkbox" className="mt-0.5 size-5 shrink-0 rounded accent-[var(--invite)]" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                <span>{docs.length ? "I have read the agreement above and accept it on behalf of my business." : "I have read and accept the Raah partner agreement on behalf of my business."} <span className="text-[var(--invite)]" aria-hidden>*</span></span>
              </label>
            )}
            {docs.length > 0 && (
              <Field label="Type your full name to sign" hint="Kept with the date and time as your acceptance.">
                <span className="relative block"><UserRound className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted" aria-hidden /><Input value={typedName} maxLength={120} autoComplete="name" placeholder="Your full name" className="pl-11" onChange={(e) => setTypedName(e.target.value)} /></span>
              </Field>
            )}
          </section>
        )}

        {accept.isError && <Alert>{errorText(accept.error)}</Alert>}

        <div className="space-y-3.5 pt-1">
          <button type="submit" disabled={!ready || accept.isPending} className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[var(--invite)] to-[var(--invite-dark)] text-base font-bold text-white shadow-[0_10px_24px_-10px_var(--invite)] transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--invite)] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none">
            {accept.isPending ? <Spinner /> : null}
            {info.needsPassword ? "Create my account" : "Accept invitation"}{!accept.isPending && <ArrowRight className="size-5" aria-hidden />}
          </button>
          <p className="flex items-center justify-center gap-1.5 text-xs text-muted"><ShieldCheck className="size-4 shrink-0" aria-hidden />Your details are encrypted and only used for your Raah account.</p>
        </div>
      </div>
    </form>
  );
}

function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div>
      <h2 className="text-lg font-bold leading-7">{title}</h2>
      {hint && <p className="mt-0.5 text-[13px] text-muted">{hint}</p>}
    </div>
  );
}

const STRENGTH = [
  { bar: "bg-border", text: "text-muted", label: "" },
  { bar: "bg-danger", text: "text-danger", label: "Weak" },
  { bar: "bg-warning", text: "text-warning", label: "Fair" },
  { bar: "bg-sky", text: "text-primary-ink", label: "Good" },
  { bar: "bg-success", text: "text-success", label: "Strong" },
];

/** A rough 0-4 score: length plus variety. Only a hint: the server enforces the real rule (12+ characters). */
function strength(p: string): number {
  if (!p) return 0;
  let n = 0;
  if (p.length >= 12) n++;
  if (p.length >= 16) n++;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) n++;
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) n++;
  return Math.max(1, Math.min(4, n));
}
