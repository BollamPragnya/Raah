import { Check } from "lucide-react";
import type { Metadata } from "next";
import { LoginForm } from "@/components/common/login-form";
import { ScenicPlaceholder } from "@/components/common/media";

export const metadata: Metadata = { title: "Sign in" };

/** Only same-site relative paths are allowed as a post-login destination (no open redirects). */
const safeNext = (v: string | string[] | undefined): string => {
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/\\") ? s : "/bookings";
};

const PERKS = ["Manage every booking in one place", "Save travellers for faster checkout", "Chat with your consultant any time"];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  return (
    <div className="mx-auto grid max-w-4xl overflow-hidden rounded-[2rem] border border-border bg-surface shadow-lift lg:grid-cols-[0.9fr_1.1fr]">
      <aside className="relative hidden flex-col justify-end overflow-hidden p-10 text-white lg:flex">
        <div className="absolute inset-0" aria-hidden>
          <ScenicPlaceholder seed="login" className="size-full" />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-[#05364f]/90 via-[#05364f]/35 to-transparent" aria-hidden />
        <div className="relative">
          <p className="text-3xl font-extrabold leading-tight tracking-tight">Welcome back, traveller</p>
          <ul className="mt-5 space-y-3">
            {PERKS.map((p) => (
              <li key={p} className="flex items-center gap-2.5 text-[15px] font-semibold">
                <span className="flex size-5 items-center justify-center rounded-full bg-white/90 text-primary-ink" aria-hidden>
                  <Check className="size-3.5" strokeWidth={3} />
                </span>
                {p}
              </li>
            ))}
          </ul>
        </div>
      </aside>
      <LoginForm next={safeNext(next)} />
    </div>
  );
}
