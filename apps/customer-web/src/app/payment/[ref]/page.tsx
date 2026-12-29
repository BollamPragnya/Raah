import type { Metadata } from "next";
import { PaymentResult } from "@/components/common/payment-result";

export const metadata: Metadata = { title: "Payment" };

export default async function PaymentPage({ params }: PageProps<"/payment/[ref]">) {
  const { ref } = await params;
  return (
    <div className="payment-result-page mx-auto py-6">
      <PaymentResult bookingRef={ref} />
    </div>
  );
}
