"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  MessageSquare,
  Search,
  Send,
  Sparkles,
} from "lucide-react";
import { Alert, Button, Card, Field, Input, Select, Textarea } from "@/components/ui/kit";
import { api, errorText } from "@/lib/api";
import { date, rupees } from "@/lib/format";

interface Hit {
  id: string;
  type: string;
  slug?: string;
  title: string;
  priceFromPaise?: number;
}

interface Departure {
  departureId: string;
  date: string;
  available: number;
  status: string;
}

interface Line {
  productType: "PACKAGE" | "EXPERIENCE" | "ROOM_TYPE" | "CRUISE";
  productId: string;
  departureId?: string;
  checkIn?: string;
  checkOut?: string;
  rooms?: number;
  options?: Record<string, unknown>;
  adults: number;
  children: number;
  label: string;
}

/** Search types the builder can quote, and the catalogue item type each one prices as. */
const QUOTABLE: Record<string, string> = {
  package: "Package",
  experience: "Experience",
  stay: "Stay",
  cruise: "Cruise",
};

const plusDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Builds a quote from packages, experiences, stays (room + dates) and cruises (cabin + sailing), publishes it, and shows the pay link. */
export function QuoteBuilder({
  leadId,
  defaultAdults,
  initialQuery,
  customerName,
  customerPhone,
  onDone,
}: {
  leadId: string;
  defaultAdults?: number | null;
  initialQuery?: string;
  customerName?: string | null;
  customerPhone?: string;
  onDone?: () => void;
}) {
  const [term, setTerm] = useState(initialQuery ?? "");
  const [picked, setPicked] = useState<Hit>();
  const [departureId, setDepartureId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [cabinId, setCabinId] = useState("");
  const today = new Date().toISOString().slice(0, 10);
  const [checkIn, setCheckIn] = useState(plusDays(today, 14));
  const [checkOut, setCheckOut] = useState(plusDays(today, 16));
  const [rooms, setRooms] = useState(1);
  const [adults, setAdults] = useState(defaultAdults ?? 2);
  const [children, setChildren] = useState(0);
  const [lines, setLines] = useState<Line[]>([]);
  const [note, setNote] = useState("");
  const [validDays, setValidDays] = useState(7);
  const [link, setLink] = useState<string>();
  const [copied, setCopied] = useState(false);

  const results = useQuery({
    queryKey: ["quote-search", term],
    enabled: term.trim().length >= 2,
    queryFn: () => api<{ hits: Hit[] }>("search", { query: { q: term, pageSize: 10 } }),
  });

  const kind = picked?.type;

  const deps = useQuery({
    queryKey: ["quote-deps", picked?.id],
    enabled: kind === "package" || kind === "experience" || kind === "cruise",
    queryFn: () =>
      api<Departure[]>("availability", {
        query: {
          itemType: kind === "cruise" ? "CRUISE" : kind === "experience" ? "EXPERIENCE" : "PACKAGE",
          itemId: picked!.id,
          from: today,
          to: plusDays(today, 300),
        },
      }),
  });

  const stay = useQuery({
    queryKey: ["quote-stay", picked?.slug],
    enabled: kind === "stay" && !!picked?.slug,
    queryFn: () =>
      api<{ roomTypes: Array<{ id: string; name: string; maxOccupancy: number; basePricePaise: number }> }>(
        `stays/${picked!.slug}`
      ),
  });

  const cruise = useQuery({
    queryKey: ["quote-cruise", picked?.slug],
    enabled: kind === "cruise" && !!picked?.slug,
    queryFn: () =>
      api<{ cabins: Array<{ id: string; name: string; pricePaise: number; maxOccupancy: number }> }>(
        `cruises/${picked!.slug}`
      ),
  });

  const create = useMutation({
    mutationFn: async () => {
      const q = await api<{ id?: string; quote?: { id: string } }>("ops/quotes", {
        method: "POST",
        body: {
          leadId,
          note: note || undefined,
          items: lines.map((l) => ({
            productType: l.productType,
            productId: l.productId,
            departureId: l.departureId,
            checkIn: l.checkIn,
            checkOut: l.checkOut,
            rooms: l.rooms,
            options: l.options,
            adults: l.adults,
            children: l.children || undefined,
          })),
        },
      });
      const quoteId = q.id ?? q.quote?.id;
      return api<{ link: string }>(`ops/quotes/${quoteId}/publish`, {
        method: "POST",
        body: { validDays },
      });
    },
    onSuccess: (r) => {
      setLink(r.link);
      setLines([]);
      onDone?.();
    },
  });

  const copyLink = async () => {
    if (!link) return;
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const sendWhatsApp = async () => {
    if (!link || !customerPhone) return;
    const cleanPhone = customerPhone.replace(/[^0-9]/g, "");
    const dialCode = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
    const greeting = customerName ? `Hello ${customerName}` : "Hello";
    const msg = `${greeting}! Here is your personalized travel quote from Raah: ${link}\n\nPlease click the link to review your itinerary and complete your booking. This quote is valid for ${validDays} days.`;
    const waUrl = `https://wa.me/${dialCode}?text=${encodeURIComponent(msg)}`;

    // Log activity to CRM
    try {
      await api(`ops/leads/${leadId}/activity`, {
        method: "POST",
        body: {
          type: "WHATSAPP",
          note: `Dispatched quote link via WhatsApp: ${link}`,
        },
      });
    } catch {
      // ignore activity error on client redirect
    }

    window.open(waUrl, "_blank", "noopener,noreferrer");
  };

  const clear = () => {
    setPicked(undefined);
    setTerm("");
    setDepartureId("");
    setRoomId("");
    setCabinId("");
  };

  const party = `${adults}A${children ? `+${children}C` : ""}`;
  const depLabel = () => {
    const d = deps.data?.find((x) => x.departureId === departureId);
    return d ? date(d.date) : "";
  };

  const canAdd =
    !!picked &&
    (kind === "stay"
      ? !!roomId && checkOut > checkIn
      : kind === "cruise"
      ? !!cabinId
      : !!departureId);

  const add = () => {
    if (!picked || !canAdd) return;
    if (kind === "stay") {
      const room = stay.data?.roomTypes.find((r) => r.id === roomId);
      setLines((l) => [
        ...l,
        {
          productType: "ROOM_TYPE",
          productId: roomId,
          checkIn,
          checkOut,
          rooms,
          adults,
          children,
          label: `${picked.title}, ${room?.name ?? "room"} · ${date(checkIn)} to ${date(checkOut)} · ${rooms} room${
            rooms > 1 ? "s" : ""
          } · ${party}`,
        },
      ]);
    } else if (kind === "cruise") {
      const cabin = cruise.data?.cabins.find((c) => c.id === cabinId);
      setLines((l) => [
        ...l,
        {
          productType: "CRUISE",
          productId: picked.id,
          departureId: departureId || undefined,
          options: { cabinId },
          adults,
          children,
          label: `${picked.title}, ${cabin?.name ?? "cabin"}${departureId ? ` · ${depLabel()}` : ""} · ${party}`,
        },
      ]);
    } else {
      setLines((l) => [
        ...l,
        {
          productType: kind === "experience" ? "EXPERIENCE" : "PACKAGE",
          productId: picked.id,
          departureId,
          adults,
          children,
          label: `${picked.title} · ${depLabel()} · ${party}`,
        },
      ]);
    }
    clear();
  };

  const openDeps = deps.data?.filter((d) => d.status === "OPEN" && d.available > 0) ?? [];

  return (
    <Card className="space-y-4 p-5 bg-white border-border shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
        <div>
          <h2 className="font-bold text-sm text-foreground flex items-center gap-1.5">
            <Sparkles size={16} className="text-primary" />
            Interactive Quote Builder
          </h2>
          <p className="text-xs text-muted">
            Search packages, experiences, stays and cruises. Generates a live locked checkout link.
          </p>
        </div>

        {initialQuery && !picked && term !== initialQuery && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => setTerm(initialQuery)}
            className="text-xs flex items-center gap-1"
          >
            <Sparkles size={12} className="text-primary" />
            Auto-Match: &quot;{initialQuery}&quot;
          </Button>
        )}
      </div>

      <Field label="Find a trip, stay or cruise from catalogue">
        <div className="relative">
          <Input
            value={picked ? picked.title : term}
            onChange={(e) => {
              setTerm(e.target.value);
              setPicked(undefined);
            }}
            placeholder="Search by name, destination or hotel..."
            className="pr-8"
          />
          {term && !picked && (
            <button
              type="button"
              onClick={clear}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-foreground text-xs"
            >
              Clear
            </button>
          )}
        </div>
      </Field>

      {!picked && results.data && (
        <ul className="divide-y divide-border rounded-xl border border-border text-sm max-h-56 overflow-y-auto">
          {results.data.hits
            .filter((h) => h.type in QUOTABLE)
            .map((h) => (
              <li key={`${h.type}:${h.id}`}>
                <button
                  type="button"
                  className="flex w-full justify-between items-center gap-2 px-3.5 py-2.5 text-left hover:bg-surface-2 transition cursor-pointer"
                  onClick={() => setPicked(h)}
                >
                  <span className="font-medium text-foreground">
                    {h.title} <span className="text-xs text-muted font-normal">({QUOTABLE[h.type]})</span>
                  </span>
                  {h.priceFromPaise !== undefined && (
                    <span className="shrink-0 text-xs font-semibold text-primary">
                      from {rupees(h.priceFromPaise)}
                    </span>
                  )}
                </button>
              </li>
            ))}
          {results.data.hits.filter((h) => h.type in QUOTABLE).length === 0 && (
            <li className="p-3 text-center text-xs text-muted">
              No matching catalogue items found.
            </li>
          )}
        </ul>
      )}

      {picked && (
        <div className="grid gap-3 sm:grid-cols-3 p-4 bg-surface-1 rounded-xl border border-border">
          {kind === "stay" && (
            <>
              <Field label="Room Type">
                <Select value={roomId} onChange={(e) => setRoomId(e.target.value)}>
                  <option value="">Choose a room</option>
                  {stay.data?.roomTypes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} (from {rupees(r.basePricePaise)}/night, max {r.maxOccupancy} guests)
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Check-in">
                <Input type="date" min={today} value={checkIn} onChange={(e) => setCheckIn(e.target.value)} />
              </Field>
              <Field label="Check-out">
                <Input type="date" min={plusDays(checkIn, 1)} value={checkOut} onChange={(e) => setCheckOut(e.target.value)} />
              </Field>
              <Field label="Rooms">
                <Input
                  type="number"
                  min={1}
                  max={20}
                  value={rooms}
                  onChange={(e) => setRooms(Math.max(1, Number(e.target.value) || 1))}
                />
              </Field>
            </>
          )}

          {kind === "cruise" && (
            <Field label="Cabin Category">
              <Select value={cabinId} onChange={(e) => setCabinId(e.target.value)}>
                <option value="">Choose a cabin</option>
                {cruise.data?.cabins.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({rupees(c.pricePaise)} per person)
                  </option>
                ))}
              </Select>
            </Field>
          )}

          {kind !== "stay" && (
            <Field label={kind === "cruise" ? "Sailing (optional)" : "Departure Date"}>
              <Select value={departureId} onChange={(e) => setDepartureId(e.target.value)}>
                <option value="">
                  {deps.isLoading ? "Loading dates..." : openDeps.length ? "Choose a date" : "No open dates"}
                </option>
                {openDeps.map((d) => (
                  <option key={d.departureId} value={d.departureId}>
                    {date(d.date)} ({d.available} seats left)
                  </option>
                ))}
              </Select>
            </Field>
          )}

          <Field label="Adults">
            <Input
              type="number"
              min={1}
              max={20}
              value={adults}
              onChange={(e) => setAdults(Math.max(1, Number(e.target.value) || 1))}
            />
          </Field>

          <Field label="Children">
            <Input
              type="number"
              min={0}
              max={20}
              value={children}
              onChange={(e) => setChildren(Math.max(0, Number(e.target.value) || 0))}
            />
          </Field>

          <div className="flex gap-2 sm:col-span-3 pt-2">
            <Button variant="secondary" disabled={!canAdd} onClick={add}>
              Add Itinerary Item
            </Button>
            <Button variant="ghost" onClick={clear}>
              Pick Different Item
            </Button>
          </div>
        </div>
      )}

      {lines.length > 0 && (
        <div className="space-y-3 pt-2 border-t border-border/60">
          <h4 className="text-xs font-bold text-foreground uppercase tracking-wider">
            Quote Items ({lines.length})
          </h4>
          <ul className="space-y-1.5 text-xs">
            {lines.map((l, i) => (
              <li
                key={i}
                className="flex justify-between items-center gap-2 rounded-xl bg-surface-2 px-3.5 py-2.5 border border-border/60"
              >
                <span className="font-medium text-foreground">{l.label}</span>
                <button
                  type="button"
                  className="shrink-0 text-danger hover:underline font-semibold cursor-pointer"
                  onClick={() => setLines((s) => s.filter((_, n) => n !== i))}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>

          <Field label="Custom Note for Customer (Optional)">
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
              placeholder="e.g. Rate includes airport transfers and daily buffet breakfast. Complimentary room upgrade subject to availability."
            />
          </Field>

          <Field label="Link Validity Period (Days)">
            <Input
              type="number"
              min={1}
              max={30}
              value={validDays}
              onChange={(e) => setValidDays(Math.min(30, Math.max(1, Number(e.target.value) || 7)))}
              className="w-24 text-xs"
            />
          </Field>

          {create.error && <Alert tone="danger">{errorText(create.error)}</Alert>}

          <Button
            loading={create.isPending}
            onClick={() => create.mutate()}
            className="w-full sm:w-auto"
          >
            Generate &amp; Publish Official Quote
          </Button>
        </div>
      )}

      {link && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-3">
          <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
            <CheckCircle2 size={18} className="text-emerald-600" />
            Official Quote Published Successfully!
          </div>

          <div className="p-2.5 bg-white border border-emerald-300 rounded-lg font-mono text-xs text-foreground break-all">
            {link}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              onClick={copyLink}
              className="flex items-center gap-1.5 text-xs"
            >
              {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
              {copied ? "Link Copied!" : "Copy Quote Link"}
            </Button>

            {customerPhone && (
              <Button
                type="button"
                onClick={sendWhatsApp}
                className="flex items-center gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <MessageSquare size={14} />
                Send via WhatsApp to Customer
              </Button>
            )}

            <a
              href={link}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs text-primary hover:underline font-semibold ml-auto"
            >
              Preview Checkout <ExternalLink size={12} />
            </a>
          </div>
        </div>
      )}
    </Card>
  );
}
