import type { Metadata } from "next";
import { GroupPay } from "@/components/common/group-pay";

export const metadata: Metadata = { title: "Pay your share", robots: { index: false } };

export default async function GroupPayPage({ params }: PageProps<"/group/pay/[token]">) {
  const { token } = await params;
  return (
    <div className="mx-auto max-w-lg py-6">
      <GroupPay token={token} />
    </div>
  );
}
