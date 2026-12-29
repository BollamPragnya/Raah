"use client";
import "@/components/shell/admin-theme.css";
import "@/components/shell/portal-ui.css";
import { Bus, Building2, ChevronDown, FileText, Globe, LayoutGrid, LogOut, Menu, Palette, Plane, Receipt, ShoppingBag, UserRound, UsersRound, Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Badge, Button, cx, Empty, Skeleton } from "@/components/ui/kit";
import { useTenantSession } from "@/hooks/use-tenant";
import { AdminSectionContext } from "@/components/shell/admin-section-context";
import { api } from "@/lib/api";
import { ROLE_LABEL, TYPE_LABEL } from "@/lib/tenant";
import { toast } from "@/components/ui/toast";

interface TenantNavItem {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string; size?: number }>;
  /** Permission needed to see the entry. The API enforces it too; this only hides dead ends. */
  needs?: string;
  /** The module this entry belongs to; hidden when the business does not have it. */
  feature?: string;
  /** Shown only when the plan includes at least one of these travel services. */
  service?: string[];
  /** Business types that never see this entry. */
  hideFor?: string[];
  /** Shown to these business types only. */
  onlyFor?: string[];
}

/** Later phases add their entries here (wallet, commissions, branding...). Hidden entries are still enforced by the API. */
export const TENANT_NAV: TenantNavItem[] = [
  { href: "/business", label: "Overview", icon: LayoutGrid, needs: "dashboard:read" },
  { href: "/business/leads", label: "Leads", icon: UsersRound, needs: "lead:read", feature: "leads" },
  { href: "/business/customers", label: "Customers", icon: UserRound, needs: "customer:read", feature: "customers" },
  { href: "/business/quotations", label: "Quotations", icon: FileText, needs: "quotation:read", feature: "quotations" },
  // Lead-based partners sell through quotations (Raah's price plus their own markup), not at a commission rate.
  { href: "/business/sell", label: "New booking", icon: ShoppingBag, needs: "booking:create", feature: "bookings", hideFor: ["LEAD_BASED"], service: ["holidays", "experiences"] },
  // Bus, cabs and the like: no catalogue, so the business types in the cost and the price. Shown only when the plan has one of them.
  { href: "/business/bookings", label: "Bookings", icon: Plane, needs: "booking:read", feature: "bookings" },
  { href: "/business/bills", label: "Bills", icon: Receipt, needs: "finance:read" },
  { href: "/business/finance", label: "Wallet & earnings", icon: Wallet, needs: "finance:read", feature: "earnings" },
  { href: "/business/franchise", label: "My franchise", icon: Building2, needs: "finance:read", onlyFor: ["FRANCHISE"] },
  { href: "/business/agreements", label: "Agreement", icon: FileText, needs: "settings:write" },
  { href: "/business/team", label: "Team & branches", icon: Building2, needs: "employee:manage", feature: "team" },
  { href: "/business/branding", label: "Branding", icon: Palette, needs: "branding:write", feature: "branding" },
  { href: "/business/domains", label: "Domains", icon: Globe, needs: "domain:manage", feature: "domains" },
];

const initials = (name: string) => name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "BU";

/** Picks between the businesses the signed-in user belongs to. Lists only what the API returned for this user. */
function BusinessSwitcher({ session }: { session: ReturnType<typeof useTenantSession> }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  const { active, memberships } = session;
  if (!active) return null;
  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" className="admin-user-button">
        <span className="admin-avatar" aria-hidden><Building2 className="size-4" /></span>
        <span className="admin-user-text">{active.name}<small>{TYPE_LABEL[active.type]}</small></span>
        <ChevronDown className={cx("size-4 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute left-0 top-[calc(100%+0.5rem)] z-50 w-72 overflow-hidden rounded-2xl border border-border bg-surface p-1.5 shadow-lift">
          <p className="px-3 pb-1 pt-1.5 text-[11px] font-bold uppercase tracking-wider text-muted">Your businesses</p>
          {memberships.map((m) => (
            <button key={m.id} role="menuitem" disabled={!m.usable} onClick={() => { session.switchTo(m.id); setOpen(false); }} aria-current={m.id === active.id ? "true" : undefined} className={cx("flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-primary-soft disabled:cursor-not-allowed disabled:opacity-60", m.id === active.id && "text-primary-ink")}>
              <span className="min-w-0"><span className="block truncate font-medium">{m.name}</span><span className="block text-xs text-muted">{ROLE_LABEL[m.role] ?? m.role} · {TYPE_LABEL[m.type]}</span></span>
              {!m.usable ? <Badge tone="warning">{m.status === "PENDING" ? "Pending" : "Suspended"}</Badge> : m.id === active.id ? <span className="text-xs text-primary">Current</span> : null}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Layout for franchise and white-label users. A separate shell from the staff console: different nav, same design system. */
export function TenantShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const session = useTenantSession();
  const [open, setOpen] = useState(false);
  // Desktop: the sidebar can be tucked into an icon rail. Remembered per browser (storage may be blocked).
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    try { setHidden(localStorage.getItem("tenant-sidebar") === "hidden"); } catch {}
  }, []);
  const toggleMenu = () => {
    if (window.matchMedia("(min-width: 1024px)").matches) {
      const next = !hidden;
      setHidden(next);
      try { localStorage.setItem("tenant-sidebar", next ? "hidden" : "open"); } catch {}
    } else setOpen((o) => !o);
  };
  // White-label and lead-based businesses show their own logo; franchises and anything unset keep Raah's.
  const ownBrand = session.active?.type === "WHITE_LABEL" || session.active?.type === "LEAD_BASED";
  const branding = useQuery({ queryKey: ["tenant-branding", session.active?.id], enabled: Boolean(session.active) && ownBrand, queryFn: () => api<{ logoUrl: string | null; displayName: string }>("tenant/branding") });
  const logoUrl = ownBrand && branding.data?.logoUrl ? branding.data.logoUrl : "/raah-logo.svg";
  const logoAlt = ownBrand && branding.data?.displayName ? branding.data.displayName : "Raah";

  useEffect(() => {
    if (!session.loading && !session.user) window.location.assign("/business-login");
  }, [session.loading, session.user]);

  // Until the business is live only Bills is open; the rest of the console would just be refused by the API.
  const router = useRouter();
  const qc = useQueryClient();
  const onBills = path.startsWith("/business/bills");
  useEffect(() => {
    if (session.locked && !onBills) router.replace("/business/bills");
  }, [session.locked, onBills, router]);
  // The moment the last bill is paid and the business switches on, open the full console.
  const wasLocked = useRef(false);
  useEffect(() => {
    if (session.locked) wasLocked.current = true;
    else if (wasLocked.current && session.active) {
      wasLocked.current = false;
      void qc.invalidateQueries({ queryKey: ["tenant-me"] });
      toast.success("Your business is live. Welcome aboard!");
      router.replace("/business");
    }
  }, [session.locked, session.active, router, qc]);

  if (session.loading || !session.user) {
    return <div className="mx-auto max-w-3xl space-y-3 p-8"><Skeleton className="h-10" /><Skeleton className="h-40" /></div>;
  }
  const features = session.me?.features;
  const locked = session.locked;
  const items = locked ? TENANT_NAV.filter((i) => i.href === "/business/bills") : TENANT_NAV.filter((i) => (!i.needs || session.can(i.needs)) && (!i.feature || !!features?.includes(i.feature)) && !i.hideFor?.includes(session.active?.type ?? "") && (!i.onlyFor || i.onlyFor.includes(session.active?.type ?? "")) && (!i.service || !session.me?.services || i.service.some((k) => session.me!.services!.includes(k))));

  return (
    <div className="admin-shell min-h-screen lg:grid" data-collapsed={hidden}>
      {open && <button type="button" aria-label="Close menu" className="fixed inset-0 z-30 bg-foreground/40 lg:hidden" onClick={() => setOpen(false)} />}
      <aside id="admin-sidebar" className={cx("admin-sidebar fixed inset-y-0 left-0 z-40 flex w-72 flex-col transition-transform duration-200 lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:w-auto lg:translate-x-0", open ? "translate-x-0" : "-translate-x-full")}>
        <div className="admin-brand-row">
          <Link href="/business" aria-label="Business home" className="admin-brand" onClick={() => setOpen(false)}>
            {/* eslint-disable-next-line @next/next/no-img-element -- the business logo is any address it saved, so it cannot go through next/image */}
            <img className="admin-brand-logo" src={logoUrl} alt={logoAlt} />
          </Link>
        </div>
        <nav aria-label="Main" className="admin-nav">
          <div className="admin-nav-group">
            {items.map((i) => (
              <Link key={i.href} href={i.href} title={i.label} aria-label={i.label} onClick={() => setOpen(false)} aria-current={i.href === "/business" ? (path === "/business" ? "page" : undefined) : path.startsWith(i.href) ? "page" : undefined}>
                <i.icon size={19} aria-hidden /><span>{i.label}</span>
              </Link>
            ))}
          </div>
        </nav>
      </aside>
      <div className="min-w-0">
        <header className="admin-topbar">
          <button type="button" className="admin-icon-button" aria-label="Toggle menu" aria-expanded={open || !hidden} aria-controls="admin-sidebar" onClick={toggleMenu}><Menu className="size-5" aria-hidden /></button>
          <BusinessSwitcher session={session} />
          <div className="admin-topbar-end">
            <span className="hidden text-sm text-muted sm:block" title={session.user.email ?? undefined}>{session.user.name ?? session.user.email}</span>
            <span className="admin-avatar" aria-hidden>{initials(session.user.name ?? session.user.email ?? "")}</span>
            <Button variant="secondary" onClick={session.logout}><LogOut className="size-4" aria-hidden /> Sign out</Button>
          </div>
        </header>
        <main className="admin-main w-full">
          {!session.active ? (
            <Empty title={session.memberships.length ? "Your business is not active yet" : "No business on this account"}>
              {session.memberships.length ? "You will get access as soon as Raah activates it. Details are in your invitation email." : "Ask your administrator to invite you."}
            </Empty>
          ) : session.locked && !onBills ? (
            <Skeleton className="h-40" />
          ) : (
            <AdminSectionContext.Provider value="Business">{children}</AdminSectionContext.Provider>
          )}
        </main>
      </div>
    </div>
  );
}
