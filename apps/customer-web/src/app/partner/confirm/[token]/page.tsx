import type { Metadata } from "next";
import { PartnerConfirm } from "@/components/common/partner-confirm";

export const metadata: Metadata = { title: "Booking confirmation", robots: { index: false } };

export default async function PartnerPage({ params }: PageProps<"/partner/confirm/[token]">) {
  const { token } = await params;
  return (
    <div className="mx-auto max-w-xl py-4">
      <PartnerConfirm token={token} />
    </div>
  );
}
