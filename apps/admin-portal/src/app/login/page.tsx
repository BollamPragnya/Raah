import { Headset, ShieldCheck, Ticket, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import { AuthSplit, type AuthPoint } from "@/components/business/auth-split";
import { StaffLogin } from "@/components/shell/staff-login";

export const metadata: Metadata = {
  title: "Sign In · Raah Operations Console",
  description: "Administrative console for Raah travel operations.",
};

const safeNext = (v: string | undefined): string =>
  v && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : "/admin/leads";

const POINTS: AuthPoint[] = [
  { icon: Ticket, title: "Bookings and leads dispatch", text: "Automated SLA queues and intelligent shift routing" },
  { icon: Headset, title: "Customer & consultant desk", text: "Full omnichannel history and supervisory reassignment" },
  { icon: Wallet, title: "Catalogue, payouts & pricing", text: "Tiered margins, dynamic markdowns and commission rules" },
  { icon: ShieldCheck, title: "Governance & plain-English audit", text: "Role-based access control with immutable session telemetry" },
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;

  return (
    <AuthSplit
      heading={
        <>
          Every journey,
          <br />
          in motion.
        </>
      }
      blurb="Orchestrating flights, holiday packages, cruises, hotels, buses, and global customer journeys from one console."
      points={POINTS}
      backdrop={
        <>
          <Image
            src="/images/dashboard-islands.png"
            alt="Raah Tropical Destinations"
            fill
            priority
            sizes="100vw"
            className="-z-20 object-cover object-center brightness-90 contrast-105"
          />
          <div className="absolute inset-0 -z-10 bg-[#070f28]/60 backdrop-blur-[2px]" aria-hidden />
        </>
      }
    >
      <StaffLogin next={safeNext(next)} />
    </AuthSplit>
  );
}
