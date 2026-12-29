"use client";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, CircleDollarSign, Plane, TrendingUp, UserRound, UsersRound } from "lucide-react";
import Link from "next/link";
import { KeyValue, PageHeader, Stat } from "@/components/ui/data";
import { Badge, Card, Skeleton } from "@/components/ui/kit";
import { useTenantSession } from "@/hooks/use-tenant";
import { api } from "@/lib/api";
import { date, dateTime, rupees, statusLabel } from "@/lib/format";
import { ROLE_LABEL, TYPE_LABEL } from "@/lib/tenant";

interface CrmSummary { totalLeads: number; openLeads: number; convertedLeads: number; conversionRatePct: number; customers: number; pendingFollowUps: Array<{ id: string; name: string; phone: string; followUpAt: string }> }
interface BookingSummary { totalBookings: number; revenuePaise: number; upcomingTravel: Array<{ ref: string; tripStartDate: string }>; recentBookings: Array<{ ref: string; status: string; totalPaise: number; createdAt: string }> }

export default function BusinessOverview() {
  const { me, active, can } = useTenantSession();
  const crm = useQuery({ queryKey: ["tenant-crm-summary", active?.id], enabled: Boolean(active), queryFn: () => api<CrmSummary>("tenant/crm/summary") });
  const bookings = useQuery({ queryKey: ["tenant-booking-summary", active?.id], enabled: Boolean(active) && can("booking:read"), queryFn: () => api<BookingSummary>("tenant/bookings/summary") });
  const domains = useQuery({ queryKey: ["tenant-domains", active?.id], enabled: Boolean(active) && can("domain:manage"), queryFn: () => api<{ items: Array<{ hostname: string; kind: string; status: string }> }>("tenant/domains") });
  if (!me || !active) return <Skeleton className="h-40" />;
  // The business's own customer website: its live address (on a developer machine, the tenant storefront runs on port 3003).
  const live = domains.data?.items.find((d) => d.status === "ACTIVE" && d.kind === "CUSTOM") ?? domains.data?.items.find((d) => d.status === "ACTIVE");
  const siteUrl = live ? (live.hostname.endsWith(".localhost") ? `http://${live.hostname}:3003` : `https://${live.hostname}`) : undefined;
  const c = crm.data;
  const b = bookings.data;

  return (
    <div className="space-y-6">
      <PageHeader title={me.tenant.name} subtitle={`${TYPE_LABEL[me.tenant.type]} business · signed in as ${ROLE_LABEL[me.role] ?? me.role}`} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Leads" value={c?.totalLeads ?? "-"} hint={c ? `${c.openLeads} open` : undefined} icon={UsersRound} />
        <Stat label="Converted" value={c?.convertedLeads ?? "-"} hint={c ? `${c.conversionRatePct}% conversion` : undefined} icon={TrendingUp} tone="success" />
        <Stat label="Customers" value={c?.customers ?? "-"} icon={UserRound} tone="accent" />
        {can("booking:read") && <Stat label="Bookings" value={b?.totalBookings ?? "-"} hint={b ? `${rupees(b.revenuePaise)} revenue` : undefined} icon={Plane} tone="warning" />}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-3 p-5">
          <h2 className="flex items-center gap-2 font-bold"><CalendarClock className="size-4 text-primary" aria-hidden /> Follow-ups due</h2>
          {!c ? <Skeleton className="h-20" /> : c.pendingFollowUps.length === 0 ? <p className="text-sm text-muted">Nothing due in the next day.</p> : (
            <ul className="divide-y divide-border">
              {c.pendingFollowUps.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <Link className="font-medium hover:underline" href={`/business/leads/${l.id}`}>{l.name}</Link>
                  <span className="text-muted">{dateTime(l.followUpAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {can("booking:read") && (
          <Card className="space-y-3 p-5">
            <h2 className="flex items-center gap-2 font-bold"><CircleDollarSign className="size-4 text-primary" aria-hidden /> Recent bookings</h2>
            {!b ? <Skeleton className="h-20" /> : b.recentBookings.length === 0 ? <p className="text-sm text-muted">No bookings yet.</p> : (
              <ul className="divide-y divide-border">
                {b.recentBookings.map((x) => (
                  <li key={x.ref} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <Link className="font-medium hover:underline" href={`/business/bookings/${x.ref}`}>{x.ref}</Link>
                    <span className="flex items-center gap-2"><Badge>{statusLabel(x.status)}</Badge>{rupees(x.totalPaise)}</span>
                  </li>
                ))}
              </ul>
            )}
            {b && b.upcomingTravel.length > 0 && <p className="border-t border-border pt-3 text-sm text-muted">Next departure: <strong className="text-foreground">{date(b.upcomingTravel[0]!.tripStartDate)}</strong> ({b.upcomingTravel[0]!.ref})</p>}
          </Card>
        )}
      </div>

      <Card className="p-5">
        <KeyValue rows={[["Business", me.tenant.name], ["Handle", me.tenant.slug], ["Your website", siteUrl ? <a key="w" className="text-primary hover:underline" href={siteUrl} target="_blank" rel="noreferrer">{siteUrl.replace(/^https?:\/\//, "")}</a> : me.tenant.status === "ACTIVE" ? "Address being set up" : "Available once the business is active"], ["Status", <Badge key="s" tone={me.tenant.status === "ACTIVE" ? "success" : "warning"}>{me.tenant.status}</Badge>]]} />
      </Card>
    </div>
  );
}
