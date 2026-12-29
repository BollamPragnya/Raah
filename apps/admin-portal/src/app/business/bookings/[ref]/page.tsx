"use client";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { KeyValue, PageHeader } from "@/components/ui/data";
import { BackLink, Badge, Card, Skeleton } from "@/components/ui/kit";
import { useTenantSession } from "@/hooks/use-tenant";
import { api } from "@/lib/api";
import { date, dateTime, rupees, statusLabel } from "@/lib/format";
import { BOOKING_TONE } from "@/lib/tenant-ui";

interface Detail { ref: string; status: string; totalPaise: number; paidPaise: number; refundedPaise: number; tripStartDate: string | null; tripEndDate: string | null; customerName: string | null; contact: { phone: string | null; email: string | null }; items: Array<{ id: string; title: string; qty: number; totalPaise: number }>; travellers: Array<{ id: string; firstName: string; lastName: string; status: string }>; timeline: Array<{ id: string; type: string; createdAt: string }> }

export default function BookingPage() {
  const { ref } = useParams<{ ref: string }>();
  const { active } = useTenantSession();
  const q = useQuery({ queryKey: ["tenant-booking", active?.id, ref], enabled: Boolean(active), queryFn: () => api<Detail>(`tenant/bookings/${ref}`) });
  const b = q.data;
  if (!b) return <Skeleton className="h-64" />;
  return (
    <div className="space-y-6">
      <BackLink href="/business/bookings">Bookings</BackLink>
      <PageHeader title={b.ref}><Badge tone={BOOKING_TONE[b.status] ?? "neutral"}>{statusLabel(b.status)}</Badge></PageHeader>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-4 p-5">
          <KeyValue rows={[["Customer", b.customerName], ["Phone", b.contact.phone], ["Email", b.contact.email], ["Travel", b.tripStartDate ? `${date(b.tripStartDate)}${b.tripEndDate ? ` to ${date(b.tripEndDate)}` : ""}` : "-"], ["Total", rupees(b.totalPaise)], ["Paid", rupees(b.paidPaise)], ...(b.refundedPaise ? [["Refunded", rupees(b.refundedPaise)] as [string, string]] : [])]} />
          <div><p className="mb-1 text-sm font-semibold">Items</p><ul className="text-sm">{b.items.map((i) => <li key={i.id} className="flex justify-between border-b border-border/70 py-1.5"><span>{i.title} × {i.qty}</span><span>{rupees(i.totalPaise)}</span></li>)}</ul></div>
          {b.travellers.length > 0 && <div><p className="mb-1 text-sm font-semibold">Travellers</p><ul className="text-sm">{b.travellers.map((t) => <li key={t.id}>{t.firstName} {t.lastName}{t.status === "CANCELLED" && " (cancelled)"}</li>)}</ul></div>}
        </Card>
        <Card className="space-y-2 p-5"><h2 className="font-bold">Timeline</h2><ul className="space-y-1.5 text-sm">{b.timeline.map((e) => <li key={e.id}><span className="font-medium">{statusLabel(e.type)}</span> <span className="text-muted">{dateTime(e.createdAt)}</span></li>)}</ul></Card>
      </div>
    </div>
  );
}
