"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { PageHeader } from "@/components/ui/data";
import { Alert, Button, Card, Field, Input, Skeleton, Textarea } from "@/components/ui/kit";
import { useTenantSession } from "@/hooks/use-tenant";
import { api, errorText } from "@/lib/api";
import { uploadBrandingImage } from "@/lib/upload";

import { toast } from "@/components/ui/toast";
interface Branding { displayName: string; logoUrl: string | null; faviconUrl: string | null; primaryColor: string; secondaryColor: string; websiteTitle: string | null; websiteDescription: string | null; supportEmail: string | null; supportPhone: string | null; social: Record<string, string>; footerText: string | null; legalName?: string | null; businessEmail?: string | null; businessPhone?: string | null; address?: string | null; website?: string | null; gstin?: string | null }
const SOCIAL = ["facebook", "instagram", "x", "youtube", "linkedin", "whatsapp"];
const blank = (v: string | null | undefined) => v ?? "";

const initialForm = (b: Branding): Record<string, string> => ({ displayName: b.displayName, logoUrl: blank(b.logoUrl), faviconUrl: blank(b.faviconUrl), primaryColor: b.primaryColor, secondaryColor: b.secondaryColor, websiteTitle: blank(b.websiteTitle), websiteDescription: blank(b.websiteDescription), supportEmail: blank(b.supportEmail), supportPhone: blank(b.supportPhone), footerText: blank(b.footerText), legalName: blank(b.legalName), businessEmail: blank(b.businessEmail), businessPhone: blank(b.businessPhone), address: blank(b.address), website: blank(b.website), gstin: blank(b.gstin), ...Object.fromEntries(SOCIAL.map((k) => [`s_${k}`, blank(b.social[k])])) });

/** White-label look and feel. Shown on the business's own website; nothing here can contain markup. */
export default function BrandingPage() {
  const { active } = useTenantSession();
  const q = useQuery({ queryKey: ["tenant-branding", active?.id], enabled: Boolean(active), queryFn: () => api<Branding>("tenant/branding") });
  return q.data ? <BrandingForm key={active?.id} initial={initialForm(q.data)} /> : <Skeleton className="h-96" />;
}

/** An image address that can be pasted or filled by uploading a file. */
function ImageField({ label, hint, value, onChange }: { label: string; hint: string; value: string; onChange: (v: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string>();
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(undefined);
    setBusy(0);
    try {
      onChange(await uploadBrandingImage(file, setBusy));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  };
  return (
    <Field label={label} hint={hint}>
      <span className="space-y-1.5">
        <span className="flex gap-2">
          <Input type="url" value={value} placeholder="Paste a link, or upload a file" onChange={(e) => onChange(e.target.value)} />
          <Button type="button" variant="secondary" disabled={busy !== null} onClick={() => input.current?.click()}><Upload className="size-4" aria-hidden /> {busy === null ? "Upload" : `${busy}%`}</Button>
        </span>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/avif" className="hidden" aria-label={`Upload ${label.toLowerCase()}`} onChange={(e) => void pick(e.target.files?.[0])} />
        {error && <span className="block text-xs text-danger">{error}</span>}
      </span>
    </Field>
  );
}

function BrandingForm({ initial }: { initial: Record<string, string> }) {
  const qc = useQueryClient();
  const [f, setF] = useState<Record<string, string>>(initial);
  const save = useMutation({
    mutationFn: () => api("tenant/branding", { method: "PUT", body: { displayName: f.displayName, logoUrl: f.logoUrl || null, faviconUrl: f.faviconUrl || null, primaryColor: f.primaryColor, secondaryColor: f.secondaryColor, websiteTitle: f.websiteTitle || null, websiteDescription: f.websiteDescription || null, supportEmail: f.supportEmail || null, supportPhone: f.supportPhone || null, footerText: f.footerText || null, legalName: f.legalName || null, businessEmail: f.businessEmail || null, businessPhone: f.businessPhone || null, address: f.address || null, website: f.website || null, gstin: f.gstin ? f.gstin.toUpperCase() : null, social: Object.fromEntries(SOCIAL.map((k) => [k, f[`s_${k}`]]).filter(([, v]) => v)) } }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["tenant-branding"] }); toast.success("Branding saved. Your website picks it up within a minute."); },
  });
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  return (
    <div className="space-y-6">
      <PageHeader title="Branding" subtitle="How your business looks to your customers: your website, quotations, proposals and booking confirmations." />
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Card className="space-y-4 p-5">
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <Field label="Business name" required><Input required maxLength={80} value={f.displayName} onChange={set("displayName")} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <ImageField label="Logo" hint="PNG, JPG, WEBP or AVIF, up to 3 MB, or a full https:// link" value={f.logoUrl} onChange={(v) => setF((x) => ({ ...x, logoUrl: v }))} />
              <ImageField label="Favicon" hint="A small square icon, up to 3 MB, or a full https:// link" value={f.faviconUrl} onChange={(v) => setF((x) => ({ ...x, faviconUrl: v }))} />
              <Field label="Primary colour" hint="Buttons and links. White text must stay readable on it."><span className="flex items-center gap-2"><input type="color" aria-label="Primary colour" value={f.primaryColor} onChange={set("primaryColor")} className="h-10 w-12 rounded" /><Input value={f.primaryColor} maxLength={7} onChange={set("primaryColor")} /></span></Field>
              <Field label="Secondary colour" hint="Highlights and offers"><span className="flex items-center gap-2"><input type="color" aria-label="Secondary colour" value={f.secondaryColor} onChange={set("secondaryColor")} className="h-10 w-12 rounded" /><Input value={f.secondaryColor} maxLength={7} onChange={set("secondaryColor")} /></span></Field>
            </div>
            <p className="text-xs font-bold uppercase tracking-wider text-muted">Business identity</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Legal business name"><Input maxLength={120} value={f.legalName} onChange={set("legalName")} /></Field>
              <Field label="GST number" hint="15 characters, if you are GST registered"><Input maxLength={15} value={f.gstin} onChange={set("gstin")} placeholder="29ABCDE1234F1Z5" /></Field>
              <Field label="Business email"><Input type="email" value={f.businessEmail} onChange={set("businessEmail")} /></Field>
              <Field label="Business phone"><Input type="tel" value={f.businessPhone} onChange={set("businessPhone")} /></Field>
              <Field label="Website"><Input type="url" value={f.website} onChange={set("website")} placeholder="https://" /></Field>
            </div>
            <Field label="Business address"><Textarea maxLength={300} value={f.address} onChange={set("address")} /></Field>
            <Field label="Website title" hint="Shown in the browser tab and search results"><Input maxLength={70} value={f.websiteTitle} onChange={set("websiteTitle")} /></Field>
            <Field label="Website description"><Textarea maxLength={200} value={f.websiteDescription} onChange={set("websiteDescription")} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Support email"><Input type="email" value={f.supportEmail} onChange={set("supportEmail")} /></Field>
              <Field label="Support phone"><Input type="tel" value={f.supportPhone} onChange={set("supportPhone")} /></Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {SOCIAL.map((k) => <Field key={k} label={`${k[0]!.toUpperCase()}${k.slice(1)} link`}><Input type="url" value={f[`s_${k}`] ?? ""} onChange={set(`s_${k}`)} placeholder="https://" /></Field>)}
            </div>
            <Field label="Footer text" hint="e.g. your licence or registration line"><Input maxLength={300} value={f.footerText} onChange={set("footerText")} /></Field>
            {save.isError && <Alert>{errorText(save.error)}</Alert>}
            {save.isSuccess && <Alert tone="success">Saved. Your website picks this up within a minute.</Alert>}
            <Button type="submit" loading={save.isPending}>Save branding</Button>
          </form>
        </Card>

        <Card className="h-fit space-y-3 p-5">
          <p className="text-sm font-semibold">Preview</p>
          <div className="overflow-hidden rounded-xl border border-border">
            <div className="flex items-center justify-between border-b border-border bg-white px-4 py-3">
              {f.logoUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={f.logoUrl} alt="" className="h-8 w-auto max-w-[140px] object-contain" /> : <span className="font-extrabold" style={{ color: f.primaryColor }}>{f.displayName}</span>}
              <span className="rounded-full px-3 py-1 text-xs font-semibold text-white" style={{ background: f.primaryColor }}>Book now</span>
            </div>
            <div className="space-y-2 bg-white p-4">
              <p className="text-lg font-extrabold">{f.websiteTitle || f.displayName}</p>
              <p className="text-sm text-muted">{f.websiteDescription || "Your description appears here."}</p>
              <span className="inline-block rounded-md px-2 py-0.5 text-xs font-bold text-white" style={{ background: f.secondaryColor }}>Offer</span>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
