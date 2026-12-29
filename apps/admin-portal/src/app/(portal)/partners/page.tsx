"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { DataTable, PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";

interface Partner {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  whatsapp: string | null;
  productType: string | null;
  productId: string | null;
  destinationId: string | null;
  active: boolean;
}

const blank = { id: "", name: "", phone: "", email: "", whatsapp: "", productId: "", productType: "ROOM_TYPE", active: true };

export default function PartnersPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["partners"], queryFn: () => api<Partner[]>("admin/partners") });
  const [f, setF] = useState(blank);
  const save = useMutation({
    mutationFn: () => {
      const body = { name: f.name.trim(), phone: f.phone.trim() || undefined, email: f.email.trim() || undefined, whatsapp: f.whatsapp.trim() || undefined, productType: f.productId ? f.productType : undefined, productId: f.productId.trim() || undefined, active: f.active };
      return f.id ? api(`admin/partners/${f.id}`, { method: "PUT", body }) : api("admin/partners", { method: "POST", body });
    },
    onSuccess: () => {
      setF(blank);
      qc.invalidateQueries({ queryKey: ["partners"] });
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Partners" actions={<a className="admin-create-action" href="#create-record">New partner</a>} />
      <p className="-mt-3 text-sm text-muted">Hotels and activity providers we ask to confirm bookings. They get a one-time link by WhatsApp or email; no account needed. If they stay silent the request escalates to the ops team.</p>
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        rowKey={(p) => p.id}
        empty="No partners yet"
        columns={[
          { header: "Name", cell: (p) => <span className="font-medium">{p.name}</span> },
          { header: "Reach", cell: (p) => [p.whatsapp && `WhatsApp ${p.whatsapp}`, p.phone, p.email].filter(Boolean).join(" · ") || "-" },
          { header: "Covers", cell: (p) => (p.productId ? `${p.productType} ${p.productId.slice(0, 8)}...` : "All their bookings") },
          { header: "State", cell: (p) => <Badge tone={p.active ? "success" : "neutral"}>{p.active ? "Active" : "Paused"}</Badge> },
          { header: "", cell: (p) => <Button variant="ghost" onClick={() => setF({ id: p.id, name: p.name, phone: p.phone ?? "", email: p.email ?? "", whatsapp: p.whatsapp ?? "", productId: p.productId ?? "", productType: p.productType ?? "ROOM_TYPE", active: p.active })}>Edit</Button> },
        ]}
      />
      <Card className="space-y-3 p-5">
        <h2 id="create-record" className="font-semibold">{f.id ? "Edit partner" : "New partner"}</h2>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field label="Name">
            <Input required maxLength={150} value={f.name} onChange={(e) => setF((s) => ({ ...s, name: e.target.value }))} />
          </Field>
          <Field label="WhatsApp number">
            <Input value={f.whatsapp} onChange={(e) => setF((s) => ({ ...s, whatsapp: e.target.value }))} maxLength={20} />
          </Field>
          <Field label="Phone">
            <Input value={f.phone} onChange={(e) => setF((s) => ({ ...s, phone: e.target.value }))} maxLength={20} />
          </Field>
          <Field label="Email">
            <Input type="email" value={f.email} onChange={(e) => setF((s) => ({ ...s, email: e.target.value }))} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Product they host (optional)" hint="Paste the product id (UUID) from the catalogue editor URL. Leave empty to match by destination or any booking.">
              <Input value={f.productId} pattern="[0-9a-fA-F\-]{36}" onChange={(e) => setF((s) => ({ ...s, productId: e.target.value }))} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={f.active} onChange={(e) => setF((s) => ({ ...s, active: e.target.checked }))} /> Send them confirmation requests
          </label>
          <div className="space-y-3 sm:col-span-2">
            {save.error && <Alert>{errorText(save.error)}</Alert>}
            <div className="flex gap-3">
              <Button type="submit" loading={save.isPending}>
                {f.id ? "Save changes" : "Add partner"}
              </Button>
              {f.id && (
                <Button type="button" variant="secondary" onClick={() => setF(blank)}>
                  Cancel
                </Button>
              )}
            </div>
          </div>
        </form>
      </Card>
    </div>
  );
}
