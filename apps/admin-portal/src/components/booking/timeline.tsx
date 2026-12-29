"use client";
import { dateTime, rupees, statusLabel } from "@/lib/format";

export interface TimelineEvent {
  at: string;
  type: string;
  from: string | null;
  to: string | null;
  actorId: string | null;
  data?: Record<string, unknown> | null;
}

const KIND: Record<string, string> = { CHANGE_DATE: "Date change", ADD_TRAVELLER: "Travellers added", CHANGE_ITEMS: "Itinerary change" };

const num = (v: unknown): number => (typeof v === "number" ? v : 0);
const money = (v: unknown): string => `${num(v) < 0 ? "-" : ""}${rupees(Math.abs(num(v)))}`;

/** One line of plain language for the events ops care about; null for the rest (the status change is shown instead). */
export function describeEvent(e: TimelineEvent): { title: string; detail?: string; tone?: "change" | "cancel" } | null {
  const d = e.data ?? {};
  switch (e.type) {
    case "modification_requested":
      return {
        title: `${KIND[String(d.kind)] ?? "Change"} requested`,
        detail: `Price difference ${money(d.diffPaise)}${num(d.feePaise) > 0 ? `, change fee ${money(d.feePaise)}` : ""}, ${d.action === "PAY" ? `customer to pay ${money(d.netPaise)}` : d.action === "REFUND" ? `customer to be refunded ${money(-num(d.netPaise))}` : "nothing to pay"}`,
        tone: "change",
      };
    case "modified":
      return {
        title: `${KIND[String(d.kind)] ?? "Booking"} applied`,
        detail: `New total ${money(d.newTotalPaise)}${num(d.feePaise) > 0 ? `, fee ${money(d.feePaise)}` : ""}${num(d.refundPaise) > 0 ? `, refund ${money(d.refundPaise)}` : ""}${num(d.addedTravellers) > 0 ? `, ${num(d.addedTravellers)} traveller(s) added` : ""}${d.toDepartureId && d.toDepartureId !== d.fromDepartureId ? ", moved to another departure" : ""}`,
        tone: "change",
      };
    case "modification_discarded":
      return { title: "Change dropped by the customer before paying", tone: "change" };
    case "partial_cancel": {
      const who = typeof d.travellerName === "string" ? d.travellerName : d.scope === "item" ? "an item" : "part of the booking";
      return {
        title: d.scope === "traveller" ? `Traveller cancelled: ${who}` : "Part of the booking cancelled",
        detail: `Refund ${money(d.refundPaise)}${num(d.feePaise) > 0 ? `, charges ${money(d.feePaise)}` : ""}${d.reason ? ` · "${String(d.reason)}"` : ""}`,
        tone: "cancel",
      };
    }
    default:
      return null;
  }
}

/** Events in the order they happened; changes and traveller cancels get a sentence of their own. */
export function Timeline({ events }: { events: TimelineEvent[] }) {
  return (
    <ol className="space-y-3 border-l border-border pl-4 text-sm">
      {events.map((e, i) => {
        const x = describeEvent(e);
        return (
          <li key={i} className="relative">
            <span className={`absolute -left-[1.4rem] top-1.5 size-2 rounded-full ${x?.tone === "cancel" ? "bg-danger" : x?.tone === "change" ? "bg-warning" : "bg-primary"}`} aria-hidden />
            <p className="font-medium">{x?.title ?? statusLabel(e.type)}</p>
            {x?.detail && <p className="text-muted">{x.detail}</p>}
            <p className="text-xs text-muted">
              {dateTime(e.at)}
              {e.from || e.to ? ` · ${e.from ?? "-"} → ${e.to ?? "-"}` : ""}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
