import type { CSSProperties, ReactNode } from "react";
import { BarChart3, ShieldCheck, UsersRound, type LucideIcon } from "lucide-react";
import { Logo } from "@/components/ui/logo";

/** Raah's signature palette: brand pink-red & clean modern accents */
const BRAND = {
  "--invite": "#e0185f",
  "--invite-dark": "#b80f4a",
  "--invite-soft": "#fde8ef",
} as CSSProperties;

export interface AuthPoint { icon: LucideIcon; title: string; text: string }

const POINTS: AuthPoint[] = [
  { icon: BarChart3, title: "Manage operations", text: "Bookings, inventory and partners" },
  { icon: UsersRound, title: "Collaborate with your team", text: "Role-based and secure access" },
  { icon: ShieldCheck, title: "Secure and reliable", text: "Enterprise-grade data protection" },
];

/** The shared split-screen frame: fits within 100% viewport height without vertical scrolling. */
export function AuthSplit({
  heading,
  blurb,
  backdrop,
  children,
}: {
  heading?: ReactNode;
  blurb?: string;
  points?: AuthPoint[];
  backdrop?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      style={BRAND}
      className={`relative flex min-h-screen lg:h-screen lg:min-h-0 items-center justify-center overflow-x-hidden overflow-y-auto lg:overflow-hidden p-3 sm:p-4 lg:p-6 ${backdrop ? "" : "bg-[#080b18]"}`}
    >
      {backdrop}
      <div className="relative grid w-full max-w-5xl xl:max-w-6xl overflow-hidden rounded-[26px] sm:rounded-[30px] bg-white shadow-[0_32px_100px_-15px_rgba(4,7,20,0.65)] ring-1 ring-white/10 lg:h-[min(650px,calc(100vh-2.5rem))] lg:grid-cols-[1.12fr_0.88fr]">
        {/* Left Side: Brand panel */}
        <aside className="relative hidden flex-col justify-between overflow-hidden bg-[#0a0d1e] text-white lg:flex p-8 xl:p-10">
          {/* Subtle Atmospheric Gradient */}
          <div aria-hidden className="absolute inset-0 bg-gradient-to-br from-[#090c1b] via-[#0d1228] to-[#180e28]" />
          <div aria-hidden className="absolute -left-12 -top-12 size-72 rounded-full bg-[#e0185f]/10 blur-3xl" />
          <div aria-hidden className="absolute -right-12 -bottom-12 size-72 rounded-full bg-[#0284c7]/10 blur-3xl" />


          {/* Top Brand Pill Header (Clean, minimal, no brown/yellow badges) */}
          <div className="relative z-10 flex items-center gap-3">
            <span className="inline-flex rounded-xl bg-white px-3.5 py-1.5 shadow-sm">
              <Logo className="[&>span]:hidden" />
            </span>
            <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold ring-1 ring-white/15 text-white/90 backdrop-blur-sm">
              Ops Console
            </span>
          </div>

          {/* Bottom Editorial Typography (Clean, elegant, no yellow text) */}
          <div className="relative z-10 pt-6">
            <h2 className="font-serif italic text-3xl sm:text-4xl xl:text-[42px] font-normal leading-[1.14] tracking-tight text-white drop-shadow-sm">
              {heading ?? (
                <>
                  Every journey,
                  <br />
                  in motion.
                </>
              )}
            </h2>
            <span aria-hidden className="mt-3 block h-1 w-16 rounded-full bg-gradient-to-r from-sky-400 to-indigo-500" />
            <p className="mt-3 max-w-sm text-xs xl:text-sm leading-relaxed text-slate-300 font-normal">
              {blurb ?? "Manage holiday packages, experiences, and customer bookings from one console."}
            </p>
          </div>
        </aside>

        {/* Right Side: Clean White Theme */}
        <main className="min-w-0 bg-white border-l border-slate-100 flex flex-col justify-center overflow-y-auto">
          <div className="flex items-center gap-3 px-6 pt-5 lg:hidden"><Logo /></div>
          {children}
        </main>
      </div>
    </div>
  );
}
