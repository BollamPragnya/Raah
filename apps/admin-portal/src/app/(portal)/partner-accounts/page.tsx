"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useState } from "react";
import { DataTable, KeyValue, PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, Select, Skeleton, Textarea } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { date, dateTime, rupees, statusLabel } from "@/lib/format";
import { confirmDialog, promptDialog } from "@/components/ui/confirm";

interface Row {
  id: string;
  legalName: string;
  displayName: string;
  type: string;
  status: string;
  contactEmail: string;
  commissionBps: number;
  agreedAt: string | null;
  bankAccountLast4: string | null;
  createdAt: string;
  _count: { products: number; documents: number };
}
interface Doc {
  id: string;
  kind: string;
  name: string;
  status: string;
  reviewNote: string | null;
  createdAt: string;
  sizeBytes: number;
}
interface Detail extends Row {
  contactPhone: string | null;
  gstin: string | null;
  pan: string | null;
  bankHolder: string | null;
  bankName: string | null;
  bankIfsc: string | null;
  bankAccountMasked: string | null;
  agreedName: string | null;
  reviewNote: string | null;
  documents: Doc[];
  products: Array<{ id: string; productType: string; productId: string; commissionBps: number | null }>;
  onboarding: { steps: Array<{ key: string; label: string; done: boolean }>; complete: boolean };
}
interface QListing {
  id: string;
  entityType: string;
  data: Record<string, unknown>;
  submittedAt: string | null;
  partner: { displayName: string; type: string };
}
interface QRate {
  id: string;
  productType: string;
  productId: string;
  productTitle: string | null;
  fromDate: string;
  toDate: string;
  costPaise: number;
  minStay: number | null;
  weekdays: number[];
  createdAt: string;
  partner: { displayName: string };
}
interface Photo {
  mediaId: string;
  caption?: string;
  url: string | null;
  alt: string | null;
}
interface QPhotos {
  id: string;
  productType: string;
  productId: string;
  productTitle: string;
  heroMediaId: string | null;
  items: Photo[];
  submittedAt: string;
  partner: { displayName: string };
  live: { heroMediaId: string | null; items: Photo[] };
}
interface QDoc {
  id: string;
  kind: string;
  name: string;
  createdAt: string;
  partner: { displayName: string };
}

const TONE: Record<string, "success" | "warning" | "danger" | "neutral"> = { ACTIVE: "success", PENDING: "warning", SUSPENDED: "danger", REJECTED: "danger", VERIFIED: "success" };
const TABS = [
  { key: "accounts", label: "Accounts" },
  { key: "docs", label: "Documents" },
  { key: "listings", label: "Listings" },
  { key: "rates", label: "Rates" },
  { key: "photos", label: "Photos" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const base = "admin/partner-accounts";
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function useCount(path: string) {
  return useQuery({ queryKey: ["pa-count", path], queryFn: () => api<unknown[]>(`${base}/${path}`), select: (r) => r.length, refetchInterval: 60_000 });
}

export default function PartnerAccountsPage() {
  const [tab, setTab] = useState<Tab>("accounts");
  const docs = useCount("queue/documents");
  const listings = useCount("queue/listings");
  const rates = useCount("queue/rates");
  const photos = useCount("queue/photos");
  const counts: Record<Tab, number | undefined> = { accounts: undefined, docs: docs.data, listings: listings.data, rates: rates.data, photos: photos.data };
  return (
    <div className="space-y-6">
      <PageHeader title="Partner accounts" subtitle="Onboarding, KYC, and everything partners send for approval. Nothing a partner proposes goes live until it is approved here." />
      <div role="tablist" className="flex flex-wrap gap-1 rounded-2xl border border-border bg-surface p-1.5 shadow-card">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)} className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${tab === t.key ? "bg-primary text-primary-fg" : "text-muted hover:bg-surface-2"}`}>
            {t.label}
            {counts[t.key] ? <span className={`rounded-full px-2 text-xs ${tab === t.key ? "bg-white/25" : "bg-warning-soft text-warning"}`}>{counts[t.key]}</span> : null}
          </button>
        ))}
      </div>
      {tab === "accounts" && <Accounts />}
      {tab === "docs" && <DocQueue />}
      {tab === "listings" && <ListingQueue />}
      {tab === "rates" && <RateQueue />}
      {tab === "photos" && <PhotoQueue />}
    </div>
  );
}

function Accounts() {
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState<string>();
  const q = useQuery({ queryKey: ["pa-list", status], queryFn: () => api<Row[]>(base, { query: { status } }) });
  return (
    <div className="space-y-4">
      <div className="max-w-xs">
        <Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All accounts</option>
          {["PENDING", "ACTIVE", "SUSPENDED", "REJECTED"].map((s) => (
            <option key={s} value={s}>
              {statusLabel(s)}
            </option>
          ))}
        </Select>
      </div>
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        rowKey={(r) => r.id}
        empty="No partner accounts yet"
        onRow={(r) => setOpen(open === r.id ? undefined : r.id)}
        columns={[
          { header: "Partner", cell: (r) => (<span><span className="font-medium">{r.displayName}</span><span className="block text-xs text-muted">{r.legalName}</span></span>) },
          { header: "Type", cell: (r) => statusLabel(r.type) },
          { header: "Status", cell: (r) => <Badge tone={TONE[r.status] ?? "neutral"}>{statusLabel(r.status)}</Badge> },
          { header: "Agreement", cell: (r) => (r.agreedAt ? date(r.agreedAt) : "Not signed") },
          { header: "Bank", cell: (r) => (r.bankAccountLast4 ? `••••${r.bankAccountLast4}` : "-") },
          { header: "Products", cell: (r) => r._count.products },
          { header: "Applied", cell: (r) => date(r.createdAt) },
        ]}
      />
      {open && <AccountDetail id={open} onClose={() => setOpen(undefined)} />}
    </div>
  );
}

function AccountDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["pa", id], queryFn: () => api<Detail>(`${base}/${id}`) });
  const [bps, setBps] = useState("");
  const [note, setNote] = useState("");
  const [link, setLink] = useState({ productType: "EXPERIENCE", productId: "", commission: "" });
  const done = () => {
    qc.invalidateQueries({ queryKey: ["pa", id] });
    qc.invalidateQueries({ queryKey: ["pa-list"] });
    qc.invalidateQueries({ queryKey: ["pa-count"] });
  };
  const act = useMutation({ mutationFn: (v: { path: string; method?: "POST" | "PUT"; body?: unknown }) => api(`${base}/${id}/${v.path}`, { method: v.method ?? "POST", body: v.body ?? {} }), onSuccess: done });
  const review = useMutation({ mutationFn: (v: { doc: string; verdict: "VERIFIED" | "REJECTED"; note?: string }) => api(`${base}/documents/${v.doc}/review`, { method: "POST", body: { verdict: v.verdict, note: v.note } }), onSuccess: done });
  const open = useMutation({ mutationFn: (doc: string) => api<{ url: string }>(`${base}/documents/${doc}/download`), onSuccess: (r) => window.open(r.url, "_blank", "noopener") });

  if (q.isLoading) return <Skeleton className="h-64" />;
  if (q.error || !q.data) return <Alert>{errorText(q.error)}</Alert>;
  const p = q.data;
  const err = act.error ?? review.error ?? open.error;
  return (
    <Card className="space-y-5 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">{p.displayName}</h2>
          <p className="text-sm text-muted">{p.legalName} · {p.contactEmail}{p.contactPhone ? ` · ${p.contactPhone}` : ""}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={TONE[p.status] ?? "neutral"}>{statusLabel(p.status)}</Badge>
          <Button variant="ghost" onClick={onClose}>Close</Button>
        </div>
      </div>
      {err && <Alert>{errorText(err)}</Alert>}
      <KeyValue
        rows={[
          ["GSTIN", p.gstin],
          ["PAN", p.pan],
          ["Bank", p.bankAccountMasked ? `${p.bankHolder} · ${p.bankName} ${p.bankIfsc} · ${p.bankAccountMasked}` : "Not added"],
          ["Agreement", p.agreedAt ? `Signed by ${p.agreedName} on ${dateTime(p.agreedAt)}` : "Not signed"],
          ["Commission", `${p.commissionBps / 100}%`],
        ]}
      />
      <div>
        <h3 className="mb-2 text-sm font-bold">Onboarding</h3>
        <ul className="space-y-1 text-sm">
          {p.onboarding.steps.map((s) => (
            <li key={s.key} className={s.done ? "text-success" : "text-warning"}>
              {s.done ? "Done" : "Missing"}: {s.label}
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="mb-2 text-sm font-bold">Documents</h3>
        {p.documents.length === 0 ? (
          <p className="text-sm text-muted">Nothing uploaded.</p>
        ) : (
          <ul className="divide-y divide-border/70 rounded-xl border border-border text-sm">
            {p.documents.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1 truncate"><strong>{d.kind}</strong> · {d.name}</span>
                <Badge tone={TONE[d.status] ?? "neutral"}>{statusLabel(d.status)}</Badge>
                <Button variant="ghost" aria-label="Open document" onClick={() => open.mutate(d.id)}><Download className="size-4" aria-hidden /></Button>
                {d.status === "PENDING" && (
                  <>
                    <Button variant="secondary" loading={review.isPending && review.variables?.doc === d.id} onClick={() => review.mutate({ doc: d.id, verdict: "VERIFIED" })}>Verify</Button>
                    <Button variant="ghost" className="text-danger" onClick={async () => { const n = (await promptDialog("Why is this document rejected?")); if (n?.trim()) review.mutate({ doc: d.id, verdict: "REJECTED", note: n.trim() }); }}>Reject</Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-border p-4">
          <h3 className="text-sm font-bold">Decision</h3>
          {p.status !== "ACTIVE" && p.status !== "SUSPENDED" && (
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Commission %" hint="Leave empty for the current rate">
                <Input type="number" min={0} max={50} step="0.5" className="w-32" value={bps} onChange={(e) => setBps(e.target.value)} />
              </Field>
              <Button loading={act.isPending && act.variables?.path === "approve"} disabled={!p.onboarding.complete} onClick={() => act.mutate({ path: "approve", body: { commissionBps: bps ? Math.round(Number(bps) * 100) : undefined } })}>Approve partner</Button>
            </div>
          )}
          {p.status === "ACTIVE" && (
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Commission %">
                <Input type="number" min={0} max={50} step="0.5" className="w-32" value={bps} placeholder={String(p.commissionBps / 100)} onChange={(e) => setBps(e.target.value)} />
              </Field>
              <Button variant="secondary" disabled={!bps} onClick={() => act.mutate({ path: "commission", method: "PUT", body: { commissionBps: Math.round(Number(bps) * 100) } })}>Change commission</Button>
            </div>
          )}
          <Field label="Note (needed to reject or suspend)">
            <Textarea className="min-h-16" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            {p.status !== "REJECTED" && p.status !== "ACTIVE" && <Button variant="danger" disabled={note.trim().length < 3} onClick={() => act.mutate({ path: "reject", body: { note } })}>Reject</Button>}
            {p.status === "ACTIVE" && <Button variant="danger" onClick={async () => (await confirmDialog("Suspend this partner? They are signed out and stop receiving requests.")) && act.mutate({ path: "suspend", body: { reason: note || undefined } })}>Suspend</Button>}
            {p.status === "SUSPENDED" && <Button onClick={() => act.mutate({ path: "reinstate" })}>Reinstate</Button>}
          </div>
          {!p.onboarding.complete && p.status === "PENDING" && <p className="text-xs text-muted">Approval unlocks when the agreement is signed, bank details are in and a KYC document is verified.</p>}
        </div>

        <div className="space-y-3 rounded-xl border border-border p-4">
          <h3 className="text-sm font-bold">Products this partner supplies</h3>
          {p.products.length === 0 ? (
            <p className="text-sm text-muted">None yet. Approving a listing links it automatically; or link an existing product here.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {p.products.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-2">
                  <span>{statusLabel(x.productType)} <span className="font-mono text-xs text-muted">{x.productId.slice(0, 8)}...</span>{x.commissionBps !== null ? ` · ${x.commissionBps / 100}%` : ""}</span>
                  <Button variant="ghost" className="text-danger" onClick={async () => (await confirmDialog("Unlink this product?")) && act.mutate({ path: `products/${x.productId}/unlink` })}>Unlink</Button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="grid gap-2 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              act.mutate({ path: "products", body: { productType: link.productType, productId: link.productId.trim(), commissionBps: link.commission ? Math.round(Number(link.commission) * 100) : undefined } });
              setLink((s) => ({ ...s, productId: "" }));
            }}
          >
            <Select aria-label="Product type" value={link.productType} onChange={(e) => setLink((s) => ({ ...s, productType: e.target.value }))}>
              {["EXPERIENCE", "PACKAGE", "CRUISE", "PROPERTY", "ROOM_TYPE"].map((t) => <option key={t} value={t}>{statusLabel(t)}</option>)}
            </Select>
            <Input aria-label="Product id" required placeholder="Product id (UUID)" pattern="[0-9a-fA-F\-]{36}" value={link.productId} onChange={(e) => setLink((s) => ({ ...s, productId: e.target.value }))} />
            <Button type="submit" variant="secondary">Link</Button>
          </form>
        </div>
      </div>
    </Card>
  );
}

function DocQueue() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["pa-docs"], queryFn: () => api<QDoc[]>(`${base}/queue/documents`) });
  const done = () => { qc.invalidateQueries({ queryKey: ["pa-docs"] }); qc.invalidateQueries({ queryKey: ["pa-count"] }); qc.invalidateQueries({ queryKey: ["pa"] }); };
  const review = useMutation({ mutationFn: (v: { id: string; verdict: string; note?: string }) => api(`${base}/documents/${v.id}/review`, { method: "POST", body: { verdict: v.verdict, note: v.note } }), onSuccess: done });
  const open = useMutation({ mutationFn: (id: string) => api<{ url: string }>(`${base}/documents/${id}/download`), onSuccess: (r) => window.open(r.url, "_blank", "noopener") });
  return (
    <div className="space-y-3">
      {(review.error || open.error) && <Alert>{errorText(review.error ?? open.error)}</Alert>}
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        rowKey={(d) => d.id}
        empty="No documents waiting"
        columns={[
          { header: "Partner", cell: (d) => <span className="font-medium">{d.partner.displayName}</span> },
          { header: "Type", cell: (d) => d.kind },
          { header: "File", cell: (d) => d.name },
          { header: "Uploaded", cell: (d) => dateTime(d.createdAt) },
          {
            header: "",
            cell: (d) => (
              <span className="flex gap-1">
                <Button variant="ghost" onClick={() => open.mutate(d.id)}><Download className="size-4" aria-hidden /> Open</Button>
                <Button variant="secondary" onClick={() => review.mutate({ id: d.id, verdict: "VERIFIED" })}>Verify</Button>
                <Button variant="ghost" className="text-danger" onClick={async () => { const n = (await promptDialog("Why is this document rejected?")); if (n?.trim()) review.mutate({ id: d.id, verdict: "REJECTED", note: n.trim() }); }}>Reject</Button>
              </span>
            ),
          },
        ]}
      />
    </div>
  );
}

function ListingQueue() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["pa-listings"], queryFn: () => api<QListing[]>(`${base}/queue/listings`) });
  const done = () => { qc.invalidateQueries({ queryKey: ["pa-listings"] }); qc.invalidateQueries({ queryKey: ["pa-count"] }); };
  const decide = useMutation({ mutationFn: (v: { id: string; approve: boolean; note?: string }) => api(`${base}/queue/listings/${v.id}/${v.approve ? "approve" : "reject"}`, { method: "POST", body: v.approve ? {} : { note: v.note } }), onSuccess: done });
  return (
    <div className="space-y-3">
      <Alert tone="info">Approving publishes the listing to the storefront straight away and links it to the partner. Photos and itineraries can be added in the catalogue afterwards.</Alert>
      {decide.error && <Alert>{errorText(decide.error)}</Alert>}
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        rowKey={(l) => l.id}
        empty="No listings waiting"
        columns={[
          { header: "Partner", cell: (l) => <span className="font-medium">{l.partner.displayName}</span> },
          { header: "Type", cell: (l) => statusLabel(l.entityType) },
          { header: "Name", cell: (l) => String(l.data.title ?? l.data.name ?? "-") },
          { header: "Price", cell: (l) => (typeof l.data.basePricePaise === "number" ? rupees(l.data.basePricePaise) : "-") },
          { header: "Sent", cell: (l) => (l.submittedAt ? dateTime(l.submittedAt) : "-") },
          {
            header: "",
            cell: (l) => (
              <span className="flex gap-1">
                <Button loading={decide.isPending && decide.variables?.id === l.id && decide.variables.approve} onClick={() => decide.mutate({ id: l.id, approve: true })}>Approve and publish</Button>
                <Button variant="ghost" className="text-danger" onClick={async () => { const n = (await promptDialog("What should the partner change?")); if (n?.trim()) decide.mutate({ id: l.id, approve: false, note: n.trim() }); }}>Send back</Button>
              </span>
            ),
          },
        ]}
      />
    </div>
  );
}

function RateQueue() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["pa-rates"], queryFn: () => api<QRate[]>(`${base}/queue/rates`) });
  const done = () => { qc.invalidateQueries({ queryKey: ["pa-rates"] }); qc.invalidateQueries({ queryKey: ["pa-count"] }); };
  const decide = useMutation({ mutationFn: (v: { id: string; approve: boolean; note?: string }) => api(`${base}/queue/rates/${v.id}/${v.approve ? "approve" : "reject"}`, { method: "POST", body: v.approve ? {} : { note: v.note } }), onSuccess: done });
  return (
    <div className="space-y-3">
      {decide.error && <Alert>{errorText(decide.error)}</Alert>}
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        rowKey={(r) => r.id}
        empty="No rates waiting"
        columns={[
          { header: "Partner", cell: (r) => <span className="font-medium">{r.partner.displayName}</span> },
          { header: "Product", cell: (r) => (r.productTitle ? <span><span className="font-medium">{r.productTitle}</span><span className="block text-xs text-muted">{statusLabel(r.productType)}</span></span> : <span>{statusLabel(r.productType)} <span className="font-mono text-xs text-muted">{r.productId.slice(0, 8)}...</span></span>) },
          { header: "Dates", cell: (r) => `${date(r.fromDate)} to ${date(r.toDate)}` },
          { header: "Rate", cell: (r) => <span className="font-semibold">{rupees(r.costPaise)}</span> },
          { header: "Days", cell: (r) => (r.weekdays?.length ? r.weekdays.map((d) => WEEKDAY[d]).join(", ") : "Every day") },
          { header: "Min stay", cell: (r) => r.minStay ?? "-" },
          {
            header: "",
            cell: (r) => (
              <span className="flex gap-1">
                <Button loading={decide.isPending && decide.variables?.id === r.id && decide.variables.approve} onClick={() => decide.mutate({ id: r.id, approve: true })}>Approve</Button>
                <Button variant="ghost" className="text-danger" onClick={async () => { const n = (await promptDialog("Why is this rate declined?")); if (n?.trim()) decide.mutate({ id: r.id, approve: false, note: n.trim() }); }}>Decline</Button>
              </span>
            ),
          },
        ]}
      />
    </div>
  );
}

function Thumbs({ items, hero, empty }: { items: Photo[]; hero: string | null; empty: string }) {
  if (items.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {items.map((i) => (
        <li key={i.mediaId} className="space-y-1">
          <div className="relative aspect-[4/3] overflow-hidden rounded-lg border border-border bg-surface-2">
            {i.url ? (
              // eslint-disable-next-line @next/next/no-img-element -- media host varies by environment
              <img src={i.url} alt={i.alt ?? ""} className="size-full object-cover" loading="lazy" />
            ) : (
              <span className="grid size-full place-items-center text-xs text-muted">Processing</span>
            )}
            {hero === i.mediaId && <span className="absolute left-1 top-1 rounded bg-primary px-1.5 text-[10px] font-bold text-primary-fg">Cover</span>}
          </div>
          <p className={`truncate text-[11px] ${i.alt ? "text-muted" : "text-warning"}`} title={i.alt ?? undefined}>
            {i.alt || "No description"}
          </p>
        </li>
      ))}
    </ul>
  );
}

/** Photos partners propose for their hotel, rooms or listings (D3-2a). Approving replaces the live photos as sent. */
function PhotoQueue() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["pa-photos"], queryFn: () => api<QPhotos[]>(`${base}/queue/photos`) });
  const done = () => { qc.invalidateQueries({ queryKey: ["pa-photos"] }); qc.invalidateQueries({ queryKey: ["pa-count"] }); };
  const decide = useMutation({ mutationFn: (v: { id: string; approve: boolean; note?: string }) => api(`${base}/queue/photos/${v.id}/${v.approve ? "approve" : "reject"}`, { method: "POST", body: v.approve ? {} : { note: v.note } }), onSuccess: done });
  if (q.isLoading) return <Skeleton className="h-64" />;
  if (q.error) return <Alert>{errorText(q.error)}</Alert>;
  return (
    <div className="space-y-4">
      <Alert tone="info">Approving replaces the live photos with the proposed set, straight away. Check that each photo shows the right place and has a useful description.</Alert>
      {decide.error && <Alert>{errorText(decide.error)}</Alert>}
      {q.data!.length === 0 && <Card className="p-6 text-center text-sm text-muted">No photos waiting</Card>}
      {q.data!.map((s) => (
        <Card key={s.id} className="space-y-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-semibold">{s.productTitle}</h3>
              <p className="text-sm text-muted">{statusLabel(s.productType)} · from {s.partner.displayName} · sent {dateTime(s.submittedAt)}</p>
            </div>
            <span className="flex gap-2">
              <Button loading={decide.isPending && decide.variables?.id === s.id && decide.variables.approve} onClick={() => decide.mutate({ id: s.id, approve: true })}>Approve and publish</Button>
              <Button variant="ghost" className="text-danger" onClick={async () => { const n = (await promptDialog("What should the partner change?")); if (n?.trim()) decide.mutate({ id: s.id, approve: false, note: n.trim() }); }}>Send back</Button>
            </span>
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <section className="space-y-2">
              <h4 className="text-sm font-bold">Proposed ({s.items.length})</h4>
              <Thumbs items={s.items} hero={s.heroMediaId} empty="No photos (removes all photos)" />
            </section>
            <section className="space-y-2">
              <h4 className="text-sm font-bold text-muted">Live now ({s.live.items.length})</h4>
              <Thumbs items={s.live.items} hero={s.live.heroMediaId} empty="No photos yet" />
            </section>
          </div>
        </Card>
      ))}
    </div>
  );
}
