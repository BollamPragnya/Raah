"use client";
import { ArrowRight, Share2, Users } from "lucide-react";
import Link from "next/link";
import { Card } from "@/components/ui/kit";

/** Another way to settle a held booking: splitting the cost with friends. */
export function PayExtras({ booking }: { booking: { ref: string; totalPaise: number } }) {
  return (
    <div className="space-y-3">
      <Card className="hp-split-card space-y-2 p-5">
        <h3 className="flex items-center gap-2 font-bold">
          <Users className="size-5 text-primary" aria-hidden /> Travelling with friends?
        </h3>
        <p className="text-sm text-muted">Split the cost. Everyone pays their own share from a personal link, and the booking confirms when the total is in.</p>
        <Link href={`/split/${booking.ref}`} className="hp-split-link inline-block text-sm font-semibold text-primary-ink hover:underline">
          <Share2 size={17} /> Split this payment <ArrowRight size={18} />
        </Link>
      </Card>
    </div>
  );
}
