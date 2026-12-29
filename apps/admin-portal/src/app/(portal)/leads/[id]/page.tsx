"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { use, useState } from "react";
import { LOSS_REASON_LABEL, TEAM_LABEL } from "@/components/leads/labels";
import { ConfirmBooking } from "@/components/leads/confirm-booking";
import { QuoteBuilder } from "@/components/leads/quote-builder";
import { LeadWhatsAppAction } from "@/components/leads/lead-whatsapp-action";
import { KeyValue, PageHeader } from "@/components/ui/data";
import { Alert, Badge, Button, Card, Field, Input, LEAD_TONE, Select, Skeleton, Textarea, BackLink } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { useStaff } from "@/hooks/use-staff";
import { api, errorText } from "@/lib/api";
import { dateTime, rupees, statusLabel } from "@/lib/format";
import type { LeadDetail } from "@/types/staff";

const STOREFRONT = process.env.NEXT_PUBLIC_STOREFRONT_URL ?? "http://localhost:3000";
const day = (d: string | null) => (d ? d.slice(0, 10) : null);

export default function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const qc = useQueryClient();
  const { can, user } = useSession();
  const manager = can("ADMIN", "OPS_MANAGER");
  const staff = useStaff();
  const q = useQuery({ queryKey: ["lead", id], queryFn: () => api<LeadDetail>(`ops/leads/${id}`), refetchInterval: 15_000 });
  // The customer's Fly Points, read-only: only the customer can spend them, on their own payment.
  const customerId = (q.data as { userId?: string | null } | undefined)?.userId;
  const points = useQuery({ queryKey: ["lead-points", customerId], enabled: !!customerId, queryFn: () => api<{ points: number; pendingPoints: number; tierLabel: string }>(`admin/loyalty/accounts/${customerId}`), retry: false });
  const [note, setNote] = useState("");
  const [type, setType] = useState<"NOTE" | "CALL" | "WHATSAPP" | "NO_ANSWER">("NOTE");
  const [losing, setLosing] = useState(false);
  const [lossReason, setLossReason] = useState("");
  const [lossNote, setLossNote] = useState("");
  const [mergeRef, setMergeRef] = useState("");
  const [bookingRef, setBookingRef] = useState("");
  const [newTrip, setNewTrip] = useState({ open: false, destinationInterest: "", travelFrom: "", travelTo: "", budget: "", notes: "" });
  const [assignNote, setAssignNote] = useState<string>();
  const [follow, setFollow] = useState({ open: false, at: "", note: "", kind: "CALL" as "CALL" | "CUSTOMER" });
  const [showQuoteBuilder, setShowQuoteBuilder] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["lead", id] });

  const addActivity = useMutation({
    mutationFn: () => api(`ops/leads/${id}/activities`, { method: "POST", body: { type, note: note || (type === "NO_ANSWER" ? "Called, no answer" : note), firstResponse: type === "CALL" || type === "WHATSAPP" || undefined } }),
    onSuccess: () => {
      setNote("");
      refresh();
    },
  });
  const setStatus = useMutation({
    mutationFn: (v: { status: string; lossReason?: string; note?: string }) => api(`ops/leads/${id}/status`, { method: "PUT", body: v }),
    onSuccess: () => {
      setLosing(false);
      refresh();
    },
  });
  // No userId means "pick the best available consultant other than the current one"; with one, it goes to that person.
  const assign = useMutation({
    mutationFn: (userId?: string) => api<{ assigneeName: string | null; queued: boolean }>(`ops/leads/${id}/assign`, { method: "POST", body: userId ? { userId } : {} }),
    onSuccess: (r) => {
      setAssignNote(r.queued ? "Nobody else has room right now: the request is waiting in the team queue and will be assigned as soon as someone frees up." : `Assigned to ${r.assigneeName ?? "a consultant"}.`);
      refresh();
    },
  });
  const followUp = useMutation({
    mutationFn: () => api(`ops/leads/${id}/follow-up`, { method: "POST", body: { at: new Date(follow.at).toISOString(), note: follow.note, kind: follow.kind } }),
    onSuccess: () => {
      setFollow({ open: false, at: "", note: "", kind: "CALL" });
      refresh();
    },
  });
  const merge = useMutation({ mutationFn: () => api(`ops/leads/${id}/merge`, { method: "POST", body: { reference: mergeRef.trim() } }), onSuccess: () => { setMergeRef(""); refresh(); } });
  const attach = useMutation({ mutationFn: () => api(`ops/leads/${id}/booking`, { method: "POST", body: { ref: bookingRef.trim() } }), onSuccess: () => { setBookingRef(""); refresh(); } });
  const raise = useMutation({
    mutationFn: () =>
      api<{ leadId: string; reference: string; duplicate: boolean }>(`ops/leads/${id}/requests`, {
        method: "POST",
        body: { destinationInterest: newTrip.destinationInterest || undefined, travelFrom: newTrip.travelFrom || undefined, travelTo: newTrip.travelTo || undefined, budgetMaxPaise: newTrip.budget ? Math.round(Number(newTrip.budget) * 100) : undefined, notes: newTrip.notes || undefined },
      }),
    onSuccess: () => {
      setNewTrip({ open: false, destinationInterest: "", travelFrom: "", travelTo: "", budget: "", notes: "" });
      refresh();
    },
  });

  if (q.isLoading) return <Skeleton className="h-64" />;
  const lead = q.data;
  if (!lead) return <Alert>{errorText(q.error)}</Alert>;
  const open = ["NEW", "CONTACTED", "QUOTED"].includes(lead.status);
  const sel = lead.selection ? Object.entries(lead.selection).filter(([, v]) => v !== null && v !== "" && typeof v !== "object") : [];
  const clock = lead.slaTimers.filter((t) => !t.satisfiedAt).sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0];
  const budget = lead.budgetMinPaise && lead.budgetMaxPaise ? `${rupees(lead.budgetMinPaise)} to ${rupees(lead.budgetMaxPaise)}` : lead.budgetMaxPaise || lead.budgetPaise ? `up to ${rupees((lead.budgetMaxPaise ?? lead.budgetPaise)!)}` : "-";

  return (
    <div className="space-y-6">
      <BackLink href="/leads">Leads</BackLink>
      <PageHeader title={lead.name ?? lead.phone}>
        <span className="font-mono text-sm text-muted">{lead.reference}</span>
        <Badge tone={LEAD_TONE[lead.status] ?? "neutral"}>{statusLabel(lead.status)}</Badge>
        {lead.priority !== "NORMAL" && open && <Badge tone="danger">{statusLabel(lead.priority)} priority</Badge>}

        {/* 1-Click WhatsApp Quick Action */}
        <LeadWhatsAppAction
          leadId={lead.id}
          phone={lead.phone}
          customerName={lead.name}
          destination={lead.destinationInterest || lead.productTitle}
          travelDates={lead.travelFrom ? `${day(lead.travelFrom)} to ${day(lead.travelTo) || ""}` : undefined}
          travellers={lead.travellers}
          staffName={user?.name ?? "Consultant"}
          quoteId={lead.quotes?.[0]?.id}
          onActivityLogged={refresh}
        />

        {manager && open && (
          <>
            <Select aria-label="Assign to" value="" onChange={(e) => e.target.value && assign.mutate(e.target.value)} className="w-48">
              <option value="">Assign to...</option>
              {staff.list
                .filter((x) => x.roles.includes("CONSULTANT"))
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name ?? x.email}
                  </option>
                ))}
            </Select>
            <Button variant="secondary" loading={assign.isPending && !assign.variables} onClick={() => assign.mutate(undefined)}>
              Auto-assign
            </Button>
          </>
        )}
      </PageHeader>
      {(setStatus.error || assign.error) && <Alert>{errorText(setStatus.error ?? assign.error)}</Alert>}
      {assignNote && <Alert tone={assignNote.startsWith("Nobody") ? "warning" : "success"}>{assignNote}</Alert>}
      {open && lead.followUpAt && lead.followUpKind === "CUSTOMER" && (
        <Alert tone="info">{`Waiting for the customer to come back. Closes automatically as "just browsing" on ${dateTime(lead.followUpAt)} unless they ask again or book. Meanwhile you get your next request from the queue.`}</Alert>
      )}
      {open && lead.followUpAt && lead.followUpKind !== "CUSTOMER" && (
        <Alert tone={new Date(lead.followUpAt) <= new Date() ? "warning" : "info"}>
          {new Date(lead.followUpAt) <= new Date()
            ? `Follow-up ${lead.followUps} of 3 is due (since ${dateTime(lead.followUpAt)}): call the customer now.`
            : `Waiting on the customer until ${dateTime(lead.followUpAt)} (follow-up ${lead.followUps} of 3). Meanwhile you get your next request from the queue. At that time it comes back to you if you are free, otherwise to the first consultant who is, with this history.`}
        </Alert>
      )}
      {open && clock && <Alert tone={new Date(clock.dueAt) < new Date() ? "danger" : "info"}>{new Date(clock.dueAt) < new Date() ? `First response overdue since ${dateTime(clock.dueAt)}.` : `Respond by ${dateTime(clock.dueAt)} (a call or WhatsApp stops the clock).`}</Alert>}

      <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
        <div className="space-y-6">
          <Card className="space-y-3 p-5">
            <KeyValue
              rows={[
                ["Assigned to", lead.assigneeName ?? "Waiting in the team queue"],
                ["Team", TEAM_LABEL[lead.team] ?? lead.team],
                ["Phone", lead.phone],
                ["Email", lead.email],
                ["Trip", lead.productTitle ?? lead.destinationInterest],
                ["Product page", lead.productUrl ? <a key="p" className="text-primary-ink underline" href={`${STOREFRONT}${lead.productUrl}`} target="_blank" rel="noreferrer">{lead.productUrl}</a> : "-"],
                ["Dates", lead.travelFrom ? `${day(lead.travelFrom)}${lead.travelTo ? ` to ${day(lead.travelTo)}` : ""}${lead.datesFlexible ? " (flexible)" : ""}` : "-"],
                ["Travellers", lead.travellers],
                ["Budget", budget],
                ["From city", lead.originCity],
                ["Trip type", lead.tripType ? statusLabel(lead.tripType) : "-"],
                ["Language", lead.language],
                ["Source", `${statusLabel(lead.source)} (${statusLabel(lead.channel)})`],
                ["Received", dateTime(lead.createdAt)],
                ["First response", lead.firstResponseAt ? dateTime(lead.firstResponseAt) : "Not yet"],
                ["Consent to contact", lead.consentAt ? `Given ${dateTime(lead.consentAt)}` : "Not recorded"],
                ...(points.data ? [["Fly Points", `${points.data.points.toLocaleString("en-IN")} (${points.data.tierLabel})${points.data.pendingPoints ? `, ${points.data.pendingPoints.toLocaleString("en-IN")} on the way` : ""}`] as [string, string]] : []),
                ...(lead.lossReason ? [["Lost because", LOSS_REASON_LABEL[lead.lossReason] ?? lead.lossReason] as [string, string]] : []),
              ]}
            />
            {sel.length > 0 && (
              <div className="rounded-lg bg-surface-2 p-3 text-sm">
                <p className="mb-1 font-semibold">What they selected</p>
                {sel.map(([k, v]) => (
                  <p key={k}>
                    <span className="text-muted">{statusLabel(k.replace(/([A-Z])/g, "_$1"))}:</span> {String(v)}
                  </p>
                ))}
              </div>
            )}
            {lead.notes && <p className="whitespace-pre-line rounded-lg bg-surface-2 p-3 text-sm">{lead.notes}</p>}
            {open && (
              <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                {(["CONTACTED", "QUOTED", "WON"] as const).map((s) => (
                  <Button key={s} variant="secondary" disabled={lead.status === s} loading={setStatus.isPending && setStatus.variables?.status === s} onClick={() => setStatus.mutate({ status: s })}>
                    Mark {statusLabel(s).toLowerCase()}
                  </Button>
                ))}
                <Button variant="ghost" onClick={() => setLosing(true)}>
                  Mark lost
                </Button>
                {(lead.firstResponseAt || lead.activities.some((a) => a.type === "NO_ANSWER")) && lead.followUps < 3 && (
                  <Button variant="ghost" onClick={() => setFollow((f) => ({ ...f, open: true }))}>
                    Customer will decide later
                  </Button>
                )}
              </div>
            )}
            {follow.open && open && (
              <form
                className="space-y-3 rounded-lg border border-border p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  followUp.mutate();
                }}
              >
                <div className="flex flex-wrap gap-4 text-sm">
                  <label className="flex items-center gap-2">
                    <input type="radio" name="kind" checked={follow.kind === "CALL"} onChange={() => setFollow((f) => ({ ...f, kind: "CALL", at: "" }))} /> I will call them again
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="radio" name="kind" checked={follow.kind === "CUSTOMER"} onChange={() => setFollow((f) => ({ ...f, kind: "CUSTOMER", at: "" }))} /> They will get back to us (prices or quote sent)
                  </label>
                </div>
                <p className="text-sm text-muted">
                  {follow.kind === "CALL"
                    ? `Parked until then: it frees one of your slots so you get the next customer now, and you are reminded when it is time. Follow-up ${lead.followUps + 1} of 3, at most 14 days ahead.`
                    : "Nobody calls them. It frees your slot now; if they ask again or book it comes back to you (or closes as won), otherwise it closes as \"just browsing\" on the date below (at most 7 days)."}
                </p>
                <div className="flex flex-wrap gap-2">
                  {(follow.kind === "CALL"
                    ? [
                        ["In 2 hours", 2 / 24],
                        ["Tomorrow 11am", -1],
                        ["In 2 days", 2],
                        ["In a week", 7],
                      ]
                    : [
                        ["2 days", 2],
                        ["3 days", 3],
                        ["7 days", 7],
                      ]
                  ).map(([label, days]) => (
                    <Button
                      key={label as string}
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        const d = new Date();
                        if (days === -1) {
                          d.setDate(d.getDate() + 1);
                          d.setHours(11, 0, 0, 0);
                        } else d.setTime(d.getTime() + (days as number) * 86_400_000);
                        const local = new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
                        setFollow((f) => ({ ...f, at: local }));
                      }}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
                <Field label={follow.kind === "CALL" ? "Call them again on" : "Close if we hear nothing by"}>
                  <Input type="datetime-local" required value={follow.at} onChange={(e) => setFollow((f) => ({ ...f, at: e.target.value }))} />
                </Field>
                <Field label="What did they say?">
                  <Input required minLength={2} maxLength={500} value={follow.note} placeholder="e.g. Checking dates with family, call after 6pm" onChange={(e) => setFollow((f) => ({ ...f, note: e.target.value }))} />
                </Field>
                {followUp.error && <Alert>{errorText(followUp.error)}</Alert>}
                <div className="flex gap-2">
                  <Button type="submit" loading={followUp.isPending}>
                    {follow.kind === "CALL" ? "Schedule follow-up" : "Wait for the customer"}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setFollow({ open: false, at: "", note: "", kind: "CALL" })}>
                    Cancel
                  </Button>
                </div>
              </form>
            )}
            {open && lead.followUps >= 3 && <p className="text-sm text-muted">Followed up 3 times already: close it as won or lost. The customer can always ask again.</p>}
            {losing && (
              <form
                className="space-y-3 rounded-lg border border-border p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  setStatus.mutate({ status: "LOST", lossReason, note: lossNote || undefined });
                }}
              >
                <Field label="Why was it lost?">
                  <Select required value={lossReason} onChange={(e) => setLossReason(e.target.value)}>
                    <option value="">Choose a reason</option>
                    {Object.entries(LOSS_REASON_LABEL).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Details (optional)">
                  <Input value={lossNote} onChange={(e) => setLossNote(e.target.value)} maxLength={500} />
                </Field>
                <div className="flex gap-2">
                  <Button type="submit" disabled={!lossReason} loading={setStatus.isPending}>
                    Close as lost
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setLosing(false)}>
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </Card>

          <Card className="space-y-4 p-5">
            <h2 className="font-semibold">Activity</h2>
            <ol className="space-y-3 text-sm">
              {lead.activities.length === 0 && <li className="text-muted">Nothing yet.</li>}
              {lead.activities.map((a) => (
                <li key={a.id} className="border-l-2 border-border pl-3">
                  <p>
                    <Badge>{statusLabel(a.type)}</Badge> <span className="ml-1 whitespace-pre-line">{a.note}</span>
                  </p>
                  <p className="text-xs text-muted">
                    {dateTime(a.createdAt)}
                    {a.actorName ? ` · ${a.actorName}` : ""}
                  </p>
                </li>
              ))}
            </ol>
            {open && (
              <form
                className="space-y-3 border-t border-border pt-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  addActivity.mutate();
                }}
              >
                <div className="flex gap-3">
                  <Select aria-label="Type" value={type} onChange={(e) => setType(e.target.value as typeof type)} className="w-40">
                    <option value="NOTE">Private note</option>
                    <option value="NO_ANSWER">Called, no answer</option>
                    <option value="CALL">Call made</option>
                    <option value="WHATSAPP">WhatsApp sent</option>
                  </Select>
                </div>
                <Field label="Details">
                  <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} required />
                </Field>
                {addActivity.error && <Alert>{errorText(addActivity.error)}</Alert>}
                <Button type="submit" loading={addActivity.isPending} disabled={!note.trim()}>
                  Log activity
                </Button>
                <p className="text-xs text-muted">Calls and WhatsApp messages count as the first response and stop the clock.</p>
              </form>
            )}
          </Card>

          {/* Quotes Section & Interactive Quote Builder */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-base text-foreground">Official Quotes</h2>
              {open && !showQuoteBuilder && (
                <Button
                  onClick={() => setShowQuoteBuilder(true)}
                  className="text-xs"
                >
                  + Build New Quote
                </Button>
              )}
            </div>

            {lead.quotes.length > 0 && (
              <Card className="space-y-2 p-5 bg-white border-border shadow-xs">
                <ul className="space-y-2 text-sm divide-y divide-border">
                  {lead.quotes.map((qt) => (
                    <li key={qt.id} className="pt-2 first:pt-0 flex items-center justify-between">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-foreground">Quote #{qt.id.slice(0, 8)}</span>
                          <span className="text-xs text-muted">v{qt.currentVersion}</span>
                          <Badge>{statusLabel(qt.status)}</Badge>
                        </div>
                      </div>
                      <span className="font-bold text-foreground">
                        {rupees(qt.versions.find((v) => v.version === qt.currentVersion)?.totalPaise ?? 0)}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            {(showQuoteBuilder || lead.quotes.length === 0) && open && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-muted uppercase tracking-wider">
                    Create Quote for this Inquiry
                  </span>
                  {showQuoteBuilder && lead.quotes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowQuoteBuilder(false)}
                      className="text-xs text-muted hover:text-foreground underline cursor-pointer"
                    >
                      Hide Builder
                    </button>
                  )}
                </div>
                <QuoteBuilder
                  leadId={lead.id}
                  defaultAdults={lead.travellers ?? 2}
                  initialQuery={lead.destinationInterest || lead.productTitle || ""}
                  customerName={lead.name}
                  customerPhone={lead.phone}
                  onDone={refresh}
                />
              </div>
            )}
          </div>
        </div>

        <div className="space-y-6">
          <Card className="space-y-3 p-5">
            <h2 className="font-semibold">This customer&apos;s other trips</h2>
            {lead.related.length === 0 ? (
              <p className="text-sm text-muted">No other requests.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {lead.related.map((r) => (
                  <li key={r.id} className="rounded-lg border border-border p-2">
                    <div className="flex items-center justify-between gap-2">
                      {r.canOpen ? (
                        <Link className="font-mono text-xs text-primary-ink underline" href={`/leads/${r.id}`}>
                          {r.reference}
                        </Link>
                      ) : (
                        <span className="font-mono text-xs">{r.reference}</span>
                      )}
                      <Badge tone={LEAD_TONE[r.status] ?? "neutral"}>{statusLabel(r.status)}</Badge>
                    </div>
                    <p>{r.productTitle ?? r.destinationInterest ?? "General enquiry"}</p>
                    <p className="text-xs text-muted">
                      {statusLabel(r.source)} · {dateTime(r.createdAt)}
                      {r.budgetMaxPaise ?? r.budgetPaise ? ` · up to ${rupees((r.budgetMaxPaise ?? r.budgetPaise)!)}` : ""}
                      {r.assigneeName ? ` · ${r.assigneeName}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {open && !newTrip.open && (
              <Button variant="secondary" onClick={() => setNewTrip((s) => ({ ...s, open: true }))}>
                New trip request for this customer
              </Button>
            )}
            {newTrip.open && (
              <form
                className="space-y-2 border-t border-border pt-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  raise.mutate();
                }}
              >
                <Field label="Where to">
                  <Input required value={newTrip.destinationInterest} onChange={(e) => setNewTrip((s) => ({ ...s, destinationInterest: e.target.value }))} maxLength={100} />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="From">
                    <Input type="date" value={newTrip.travelFrom} onChange={(e) => setNewTrip((s) => ({ ...s, travelFrom: e.target.value }))} />
                  </Field>
                  <Field label="To">
                    <Input type="date" value={newTrip.travelTo} onChange={(e) => setNewTrip((s) => ({ ...s, travelTo: e.target.value }))} />
                  </Field>
                </div>
                <Field label="Budget up to (₹)">
                  <Input type="number" min={0} value={newTrip.budget} onChange={(e) => setNewTrip((s) => ({ ...s, budget: e.target.value }))} />
                </Field>
                <Field label="Notes">
                  <Textarea value={newTrip.notes} onChange={(e) => setNewTrip((s) => ({ ...s, notes: e.target.value }))} maxLength={2000} />
                </Field>
                {raise.error && <Alert>{errorText(raise.error)}</Alert>}
                <div className="flex gap-2">
                  <Button type="submit" loading={raise.isPending}>
                    Raise request
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setNewTrip((s) => ({ ...s, open: false }))}>
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </Card>

          {lead.booking && (
            <Card className="p-5">
              <h2 className="font-semibold">Booking {lead.booking.ref}</h2>
              <p className="mt-1 text-sm text-muted">
                {statusLabel(lead.booking.status)} · paid {rupees(lead.booking.paidPaise)} of {rupees(lead.booking.totalPaise)}. Payment links and refunds are on the booking page.
              </p>
              <Link href={`/bookings/${lead.booking.ref}`} className="mt-2 inline-block text-sm font-semibold text-primary-ink underline">
                Open booking {lead.booking.ref}
              </Link>
            </Card>
          )}

          {open && !lead.booking && lead.source !== "CLUB_ENQUIRY" && <ConfirmBooking leadId={lead.id} defaults={{ travelFrom: lead.travelFrom, travelTo: lead.travelTo, adults: lead.travellers, title: lead.productTitle ?? lead.destinationInterest }} onDone={refresh} />}

          {open && lead.source !== "CLUB_ENQUIRY" && <QuoteBuilder leadId={lead.id} defaultAdults={lead.travellers} onDone={refresh} />}

          {open && (
            <Card className="space-y-3 p-5">
              <h2 className="font-semibold">Booked without the pay link?</h2>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  attach.mutate();
                }}
              >
                <Input aria-label="Booking reference" placeholder="AF-26-XXXXXX" value={bookingRef} onChange={(e) => setBookingRef(e.target.value)} required />
                <Button type="submit" variant="secondary" loading={attach.isPending}>
                  Attach and win
                </Button>
              </form>
              {attach.error && <Alert>{errorText(attach.error)}</Alert>}
            </Card>
          )}

          {manager && open && (
            <Card className="space-y-3 p-5">
              <h2 className="font-semibold">Merge a duplicate into this one</h2>
              <p className="text-xs text-muted">Moves the other request&apos;s history and quotes here and closes it. Same customer only.</p>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  merge.mutate();
                }}
              >
                <Input aria-label="Reference to merge" placeholder="EQ-26-XXXXXXX" value={mergeRef} onChange={(e) => setMergeRef(e.target.value)} required />
                <Button type="submit" variant="secondary" loading={merge.isPending}>
                  Merge
                </Button>
              </form>
              {merge.error && <Alert>{errorText(merge.error)}</Alert>}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
