import { CalendarClock, CheckCircle2, CircleAlert, XCircle } from "lucide-react";
import { date, rupees } from "@/lib/format";
import type { Booking } from "@/types/api";

/**
 * The first thing a customer reads after paying. It answers one question — "am I going, and is anything expected of
 * me?" — because a page that says only "Fulfilled" and "dates to be confirmed" reads like the money went nowhere.
 * Every state here either confirms something or names the next step and who owns it.
 */

type Tone = "ok" | "waiting" | "due" | "off";

const TONE: Record<Tone, { box: string; icon: string }> = {
  ok: { box: "border-success/30 bg-success-soft", icon: "text-success" },
  waiting: { box: "border-primary/25 bg-primary-soft", icon: "text-primary-ink" },
  due: { box: "border-warning/35 bg-warning-soft", icon: "text-warning" },
  off: { box: "border-border bg-surface-2", icon: "text-muted" },
};

const ICON = { ok: CheckCircle2, waiting: CalendarClock, due: CircleAlert, off: XCircle };

function travelWindow(b: Booking): string | null {
  if (!b.tripStartDate) return null;
  const from = date(b.tripStartDate);
  return b.tripEndDate && b.tripEndDate !== b.tripStartDate ? `${from} to ${date(b.tripEndDate)}` : from;
}

export function BookingStatus({ b, club }: { b: Booking; club: boolean }) {
  const dates = travelWindow(b);
  const due = Math.max(0, b.totalPaise - b.paidPaise);
  // A package or experience sold without a fixed departure: our team still has to agree the dates with the supplier.
  const awaitingDates = !club && !b.tripStartDate && b.items.some((i) => (i.productType === "PACKAGE" || i.productType === "EXPERIENCE") && !i.departureId);
  const preferred = b.items.find((i) => i.meta?.preferredDate)?.meta?.preferredDate;

  let tone: Tone = "ok";
  let title = "Confirmed";
  let body: string;

  if (b.status === "CANCELLED") {
    tone = "off";
    title = "Cancelled";
    body = b.refundedPaise > 0 ? `${rupees(b.refundedPaise)} has been refunded to the way you paid. Banks usually take 5 to 7 working days to show it.` : "No payment was taken for this booking.";
  } else if (b.status === "HELD" || b.status === "PAYMENT_PENDING") {
    tone = "due";
    title = "Not paid yet";
    body = `This booking is held for you but is not confirmed until ${rupees(due)} is paid.`;
  } else if (due > 0) {
    tone = "due";
    title = "Confirmed, balance to pay";
    body = `${rupees(due)} is still to pay. Your place is held; see Payments for the date it is due.`;
  } else if (awaitingDates) {
    tone = "waiting";
    title = "Paid — we are confirming your dates";
    body = `Your payment is complete.${preferred ? ` We are confirming ${date(preferred)} with the hotel and suppliers.` : " We are confirming your travel dates with the hotel and suppliers."} Our team will contact you${b.contact.phone ? ` on ${b.contact.phone}` : ""} to agree them. Nothing is needed from you now.`;
  } else if (club) {
    title = "Membership active";
    body = "Your membership is active. Manage it from your account.";
  } else {
    title = dates ? "Confirmed" : "Confirmed";
    body = dates ? `You are travelling ${dates}. Your documents are below and will be here before you travel.` : "Your booking is confirmed. Your documents are below and will be here before you travel.";
  }

  const Icon = ICON[tone];
  return (
    <div className={`flex gap-3 rounded-2xl border p-4 ${TONE[tone].box}`} role="status">
      <Icon className={`mt-0.5 size-5 shrink-0 ${TONE[tone].icon}`} aria-hidden />
      <div className="min-w-0">
        <p className="font-bold">{title}</p>
        <p className="mt-0.5 text-sm leading-6 text-foreground/80">{body}</p>
      </div>
    </div>
  );
}
