"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { callbackEmailError, callbackPhoneError, limitPhoneInput, normalisePastedPhone, sanitiseNameInput } from "@/components/common/callback-validation";
import { Alert, Badge, Button, Card, Field, Input, Loading, Select } from "@/components/ui/kit";
import { NumberInput } from "@/components/ui/number-input";
import { api, ApiError, errorText } from "@/lib/api";
import { dateTime, rupees, statusLabel } from "@/lib/format";
import type { Booking } from "@/types/api";
import { confirmDialog } from "@/components/ui/confirm";

interface Group {
  id: string;
  status: "OPEN" | "COMPLETE" | "EXPIRED";
  expiresAt: string;
  totalPaise: number;
  progress: { paidShares: number; totalShares: number; paidPaise: number; totalPaise: number; percent: number };
  shares: Array<{ id: string; name: string; contact: string | null; amountPaise: number; status: string; paidAt: string | null }>;
  links?: Array<{ shareId: string; name: string; url: string }>;
}

const TONE: Record<string, "success" | "warning" | "neutral"> = { PAID: "success", PENDING: "warning", EXPIRED: "neutral" };

/** One box takes a mobile or an email: anything that so far reads as a number follows the phone rules. */
const readsAsPhone = (v: string) => /^\s*[+\d][\d\s()+-]*$/u.test(v);
const contactError = (v: string): string | undefined => {
  const contact = v.trim();
  if (!contact) return undefined;
  return readsAsPhone(contact) ? callbackPhoneError(normalisePastedPhone(contact, "IN") ?? "") : callbackEmailError(contact);
};

function CopyLink({ url }: { url: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant="secondary"
      onClick={async () => {
        await navigator.clipboard.writeText(url).catch(() => undefined);
        setDone(true);
        setTimeout(() => setDone(false), 2000);
      }}
    >
      {done ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {done ? "Copied" : "Copy link"}
    </Button>
  );
}

function Create({ booking, onCreated }: { booking: Booking; onCreated: (g: Group) => void }) {
  const [n, setCount] = useState(3);
  const [hours, setHours] = useState("24");
  const [people, setPeople] = useState<Array<{ name: string; contact: string }>>([]);
  const [contactErrors, setContactErrors] = useState<Array<string | undefined>>([]);
  const row = (i: number) => people[i] ?? { name: "", contact: "" };
  const set = (i: number, k: "name" | "contact", v: string) =>
    setPeople((p) => {
      const next = [...p];
      while (next.length <= i) next.push({ name: "", contact: "" });
      next[i] = { ...next[i]!, [k]: v };
      return next;
    });
  const create = useMutation({
    mutationFn: () => {
      // Same even split the API uses: shares differ by at most one paisa and add up to the total exactly.
      const base = Math.floor(booking.totalPaise / n);
      const extra = booking.totalPaise - base * n;
      const members = Array.from({ length: n }, (_, i) => ({ name: row(i).name.trim() || (i === 0 ? "You" : `Traveller ${i + 1}`), contact: row(i).contact.trim() || undefined, amountPaise: base + (i < extra ? 1 : 0) }));
      return api<Group>(`group-bookings/${booking.ref}`, { method: "POST", idempotent: true, body: { members, windowHours: Number(hours) } });
    },
    onSuccess: onCreated,
  });
  const each = Math.floor(booking.totalPaise / n);

  return (
    <Card className="space-y-5 p-6">
      <div>
        <h2 className="text-lg font-bold">Split this trip between friends</h2>
        <p className="mt-1 text-sm text-muted">Everyone pays their own share from a personal link. The booking confirms once the full {rupees(booking.totalPaise)} is in. If time runs out, anything paid is refunded.</p>
      </div>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const next = Array.from({ length: n }, (_, i) => contactError(row(i).contact));
          setContactErrors(next);
          if (!next.some(Boolean)) create.mutate();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="How many people pay?" hint={`About ${rupees(each)} each, including you`}>
            <NumberInput min={2} max={20} required value={n} onValueChange={setCount} />
          </Field>
          <Field label="Time to pay">
            <Select value={hours} onChange={(e) => setHours(e.target.value)}>
              <option value="6">6 hours</option>
              <option value="24">24 hours</option>
              <option value="48">48 hours</option>
              <option value="72">72 hours</option>
            </Select>
          </Field>
        </div>
        <fieldset className="space-y-2">
          <legend className="text-[13px] font-semibold">Who is paying? <span className="font-normal text-muted">(add a mobile number or email and we send them their link)</span></legend>
          {Array.from({ length: n }, (_, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-2">
              <Input aria-label={`Person ${i + 1} name`} placeholder={i === 0 ? "You" : `Traveller ${i + 1}`} value={row(i).name} maxLength={80} onChange={(e) => set(i, "name", sanitiseNameInput(e.target.value))} />
              <div>
                <Input aria-label={`Person ${i + 1} mobile or email`} placeholder="Mobile or email (optional)" value={row(i).contact} maxLength={120} aria-invalid={!!contactErrors[i]} onChange={(e) => { set(i, "contact", readsAsPhone(e.target.value) ? limitPhoneInput(e.target.value, "IN") : e.target.value); setContactErrors((current) => current.map((entry, j) => (j === i ? undefined : entry))); }} />
                {contactErrors[i] && <p className="mt-1 text-xs text-danger" role="alert">{contactErrors[i]}</p>}
              </div>
            </div>
          ))}
        </fieldset>
        {create.error && <Alert>{errorText(create.error)}</Alert>}
        <Button type="submit" loading={create.isPending}>
          Create payment links
        </Button>
      </form>
    </Card>
  );
}

function View({ g, bookingRef, fresh }: { g: Group; bookingRef: string; fresh?: Group["links"] }) {
  const qc = useQueryClient();
  const [links, setLinks] = useState<Record<string, string>>(() => Object.fromEntries((fresh ?? []).map((l) => [l.shareId, l.url])));
  const refresh = () => qc.invalidateQueries({ queryKey: ["group", bookingRef] });
  const resend = useMutation({ mutationFn: (id: string) => api<{ shareId: string; url: string }>(`group-bookings/${bookingRef}/shares/${id}/resend`, { method: "POST" }), onSuccess: (r) => setLinks((l) => ({ ...l, [r.shareId]: r.url })) });
  const cancel = useMutation({ mutationFn: () => api(`group-bookings/${bookingRef}/cancel`, { method: "POST" }), onSuccess: () => { refresh(); qc.invalidateQueries({ queryKey: ["booking", bookingRef] }); } });
  const p = g.progress;

  return (
    <div className="space-y-4">
      <Card className="space-y-4 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">{rupees(p.paidPaise)} of {rupees(p.totalPaise)} paid</h2>
            <p className="text-sm text-muted">{p.paidShares} of {p.totalShares} people have paid{g.status === "OPEN" ? ` · pay by ${dateTime(g.expiresAt)}` : ""}</p>
          </div>
          <Badge tone={g.status === "COMPLETE" ? "success" : g.status === "OPEN" ? "warning" : "neutral"}>{g.status === "OPEN" ? "Waiting for payments" : g.status === "COMPLETE" ? "Fully paid" : "Closed"}</Badge>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={p.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Payment progress">
          <div className="h-full rounded-full bg-success transition-all" style={{ width: `${p.percent}%` }} />
        </div>
        {g.status === "COMPLETE" && (
          <Alert tone="success">
            Everyone has paid. Your booking is confirmed. <Link className="font-semibold underline" href={`/bookings/${bookingRef}`}>View your trip</Link>
          </Alert>
        )}
        {g.status === "EXPIRED" && <Alert tone="warning">Time ran out before everyone paid. The seats were released and anything already paid is being refunded.</Alert>}
      </Card>

      <Card className="p-2 sm:p-4">
        <ul className="divide-y divide-border/70">
          {g.shares.map((s) => (
            <li key={s.id} className="space-y-2 px-3 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <span className="min-w-0 flex-1 font-medium">{s.name}</span>
                <span className="font-semibold">{rupees(s.amountPaise)}</span>
                <Badge tone={TONE[s.status] ?? "neutral"}>{statusLabel(s.status)}</Badge>
                {g.status === "OPEN" && s.status === "PENDING" && (
                  <Button variant="ghost" aria-label={`Get a new link for ${s.name}`} loading={resend.isPending && resend.variables === s.id} onClick={() => resend.mutate(s.id)}>
                    <RefreshCw className="size-4" aria-hidden /> New link
                  </Button>
                )}
              </div>
              {links[s.id] && s.status === "PENDING" && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-2 p-2">
                  <input readOnly aria-label={`Payment link for ${s.name}`} value={links[s.id]} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 bg-transparent px-2 text-xs" />
                  <CopyLink url={links[s.id]!} />
                </div>
              )}
              {s.status === "PENDING" && !links[s.id] && g.status === "OPEN" && <p className="text-xs text-muted">Links are shown only once, when created. If {s.name} lost theirs, “New link” makes a fresh one and the old one stops working.</p>}
            </li>
          ))}
        </ul>
        {resend.error && <div className="p-3"><Alert>{errorText(resend.error)}</Alert></div>}
      </Card>

      {g.status === "OPEN" && (
        <Button variant="ghost" className="text-danger" loading={cancel.isPending} onClick={async () => (await confirmDialog("Cancel the split? Seats are released and anything already paid is refunded.")) && cancel.mutate()}>
          Cancel this split
        </Button>
      )}
      {cancel.error && <Alert>{errorText(cancel.error)}</Alert>}
    </div>
  );
}

/** The booking owner's page: set up the split, share the links, watch who has paid. */
export function SplitPay({ bookingRef }: { bookingRef: string }) {
  const qc = useQueryClient();
  const booking = useQuery({ queryKey: ["booking", bookingRef], queryFn: () => api<Booking>(`bookings/${bookingRef}`) });
  const group = useQuery({
    queryKey: ["group", bookingRef],
    queryFn: () => api<Group>(`group-bookings/${bookingRef}`).catch((e) => (e instanceof ApiError && e.status === 404 ? null : Promise.reject(e))),
    refetchInterval: (q) => (q.state.data?.status === "OPEN" ? 10_000 : false),
  });
  const [fresh, setFresh] = useState<Group["links"]>();

  if (booking.isLoading || group.isLoading) return <Loading className="h-64" />;
  if (booking.error || !booking.data) return <Alert>{errorText(booking.error)}</Alert>;
  const b = booking.data;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Booking <strong className="text-foreground">{b.ref}</strong> · {rupees(b.totalPaise)} ·{" "}
        <Link href={`/bookings/${b.ref}`} className="font-semibold text-primary-ink hover:underline">
          View trip
        </Link>
      </p>
      {group.error ? (
        <Alert>{errorText(group.error)}</Alert>
      ) : group.data ? (
        <View key={group.data.id} g={group.data} bookingRef={b.ref} fresh={fresh} />
      ) : ["HELD", "PAYMENT_PENDING"].includes(b.status) ? (
        <Create
          booking={b}
          onCreated={(g) => {
            setFresh(g.links);
            qc.setQueryData(["group", bookingRef], g);
            qc.invalidateQueries({ queryKey: ["booking", bookingRef] });
          }}
        />
      ) : (
        <Alert tone="info">Only a booking that is still waiting for payment can be split.</Alert>
      )}
    </div>
  );
}
