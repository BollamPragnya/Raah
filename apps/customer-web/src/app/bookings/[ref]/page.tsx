import type { Metadata } from "next";
import { BookingDetail } from "@/components/common/booking-detail";

export const metadata: Metadata = { title: "Booking" };

export default async function BookingPage({ params }: PageProps<"/bookings/[ref]">) {
  const { ref } = await params;
  return <BookingDetail bookingRef={ref} />;
}
