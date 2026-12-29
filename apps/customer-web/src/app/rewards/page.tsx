import type { Metadata } from "next";
import { Rewards } from "@/components/common/rewards";

export const metadata: Metadata = { title: "Fly Points" };

export default function RewardsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-3xl font-bold">Fly Points</h1>
      <Rewards />
    </div>
  );
}
