import type { Metadata } from "next";
import { Checkout, CheckoutHeader } from "@/components/common/checkout";
import "@/components/common/holiday-booking.css";

export const metadata: Metadata = { title: "Checkout" };

export default function CheckoutPage() {
  return (
    <div className="holiday-checkout space-y-6">
      <CheckoutHeader />
      <Checkout />
    </div>
  );
}
