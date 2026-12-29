"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import Image from "next/image";
import { ArrowRight, CalendarDays, Check, CreditCard, Eye, FileText, Mail, MapPin, Phone, Plane, Star, Ticket, Users } from "lucide-react";
import { Photo } from "@/components/common/media";
import "./booking-confirmation.css";
import { TrackEvent } from "@/components/common/analytics";
import { Alert, Card, Spinner } from "@/components/ui/kit";
import { api } from "@/lib/api";
import { rupees } from "@/lib/format";
import type { Booking, PackageDetail, SearchResponse } from "@/types/api";

const FINAL = ["CONFIRMED", "FULFILLED", "COMPLETED", "CANCELLED", "REFUNDED", "EXPIRED"];

/** Payment confirmation arrives by webhook, so poll the booking for a short while. */
export function PaymentResult({ bookingRef }: { bookingRef: string }) {
  const q = useQuery({
    queryKey: ["booking", bookingRef],
    queryFn: () => api<Booking>(`bookings/${bookingRef}`),
    refetchInterval: (query) => (query.state.data && FINAL.includes(query.state.data.status) ? false : 2000),
  });
  const b = q.data;
  const packageItem = b?.items.find((item) => item.productType === "PACKAGE");
  const trip = useQuery({
    queryKey: ["confirmed-package", packageItem?.productId],
    enabled: !!packageItem,
    queryFn: async () => {
      for (let page = 1; ; page++) {
        const results = await api<SearchResponse>("search", { query: { type: "package", pageSize: 50, page } });
        const hit = results.hits.find((item) => item.id === packageItem?.productId);
        if (hit) return api<PackageDetail>(`packages/${encodeURIComponent(hit.slug)}`);
        if (page * 50 >= results.total) return null;
      }
    },
  });

  if (!b) return <p className="flex items-center gap-2 text-muted"><Spinner /> Checking your payment...</p>;

  if (b.status === "CONFIRMED" || b.status === "FULFILLED" || b.status === "COMPLETED") {
    return (
      <div className="booking-confirmation">
        <TrackEvent name="purchase" props={{ booking_ref: b.ref, value_paise: b.totalPaise, currency: b.currency, items: b.items.length }} />
        <section className="bc-success"><div className="bc-art"><Image src="/images/booking-confirmed.svg" alt="Travel suitcase, camera and plane surrounded by tropical leaves" width={460} height={420} priority /></div><div className="bc-success-copy"><span className="bc-check"><Check size={40} strokeWidth={4} /></span><h1>You are <span>booked!</span></h1><p>Your holiday is confirmed. Your booking details are ready to view below.</p>{b.contact.phone && <p className="bc-contact">Booking contact: <strong>{b.contact.phone}</strong></p>}<div className="bc-receipt"><div><FileText /><span><small>Booking reference</small><strong>{b.ref}</strong></span></div><div><CreditCard /><span><small>Amount paid</small><strong>{rupees(b.paidPaise)}</strong></span><span className="bc-paid"><Check size={14} />{b.paidPaise < b.totalPaise ? "Deposit paid" : "Paid"}</span></div></div>{b.paidPaise < b.totalPaise && <p className="bc-balance">Remaining balance: {rupees(b.totalPaise - b.paidPaise)}. Due before travel.</p>}<div className="bc-actions"><Link className="bc-primary" href={`/bookings/${b.ref}`}><Eye size={19} />View booking details <ArrowRight size={18} /></Link><Link className="bc-secondary" href="/search?type=package"><Plane size={18} />Keep exploring <ArrowRight size={18} /></Link></div></div></section>
        <section className="bc-help" aria-label="Manage your booking"><div><Mail /><h2>Booking details</h2><p>Keep your reference handy. Your booking contact details are saved with this trip.</p></div><div><Ticket /><h2>Tickets & vouchers</h2><p>Find available documents and itinerary updates in your booking.</p><Link href={`/bookings/${b.ref}`}>View documents →</Link></div><div><Phone /><h2>Travel support</h2><p>Need help? Our team can help with your trip.</p><Link href="/support">Contact support →</Link></div><div><Star /><h2>Manage booking</h2><p>View your trip and available booking options.</p><Link href="/bookings">View my trips →</Link></div></section>
        {(trip.data || packageItem) && <section className="bc-trip">{trip.data && <Photo media={trip.data.image} seed={trip.data.slug} className="bc-trip-photo" />}<div><h2>{trip.data?.title ?? packageItem?.title}</h2><div className="bc-trip-meta">{trip.data && <><span><CalendarDays size={15} />{trip.data.durationDays} Days / {trip.data.durationNights} Nights</span><span><MapPin size={15} />{trip.data.destination.name}</span></>}<span><Users size={15} />{b.travellers.length} travellers</span></div>{trip.data?.summary && <p>{trip.data.summary}</p>}</div><Link className="bc-secondary" href="/search?type=package">Explore more holidays <ArrowRight size={17} /></Link></section>}
      </div>
    );
  }
  if (b.status === "CANCELLED" || b.status === "REFUNDED" || b.status === "EXPIRED") {
    return (
      <Alert tone="danger">
        This booking is {b.status.toLowerCase()}. If money was taken it will be refunded automatically. <Link className="underline" href="/support">Contact support</Link> if you need help.
      </Alert>
    );
  }
  return (
    <Card className="space-y-2 p-6 text-center">
      <p className="flex items-center justify-center gap-2 font-semibold"><Spinner /> Confirming your payment...</p>
      <p className="text-sm text-muted">This usually takes a few seconds. You can safely leave this page; we will message you when it is confirmed.</p>
    </Card>
  );
}
