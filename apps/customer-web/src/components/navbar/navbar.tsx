"use client";
import { BadgePercent, ChevronDown, House, LogOut, Menu, MessageCircle, Phone, PlaneTakeoff, ShoppingCart, Ticket, TreePalm, User, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, Suspense, useContext, useEffect, useRef, useState } from "react";
import { Logo } from "@/components/ui/logo";
import "./masthead.css";
import { HeaderSearch } from "./header-search";
import { HolidaysMenu } from "./holidays-menu";
import { cx } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { linkVisible, type ServiceMap } from "@/lib/service-routes";
import { useSite } from "@/lib/brand-context";

const LINKS = [
  { href: "/", label: "Home", icon: House },
  { href: "/search?type=package", label: "Trip finder", icon: TreePalm },
  { href: "/events", label: "Events", icon: Ticket },
  { href: "/offers", label: "Offers", icon: BadgePercent },
  { href: "/about-us", label: "Our story", icon: House },
];

const Services = createContext<ServiceMap>({});
function useAllLinks() {
  const services = useContext(Services);
  return LINKS.filter((l) => linkVisible(services, l.href));
}

const DETAIL_PATH: Record<string, string> = { package: "/packages", experience: "/experiences" };

function useIsActive() {
  const path = usePathname();
  const type = useSearchParams().get("type");
  return (href: string) => {
    const [base, query] = href.split("?");
    if (base === "/") return path === "/";
    // A product page belongs to the menu item that lists it (Holidays, Experiences, Stays).
    const detail = query && DETAIL_PATH[query.replace("type=", "")];
    if (detail && path.startsWith(`${detail}/`)) return true;
    if (path !== base && !path.startsWith(`${base}/`)) return false;
    return query ? query === `type=${type}` : true;
  };
}

function DesktopLinks({ isActive }: { isActive: (href: string) => boolean }) {
  const links = useAllLinks();
  const link = (l: (typeof LINKS)[number]) =>
    l.href === "/search?type=package" ? (
      <HolidaysMenu href={l.href} label={l.label} active={isActive(l.href)} />
    ) : (
      <Link href={l.href} aria-current={isActive(l.href) ? "page" : undefined} className={cx("nav-item", isActive(l.href) && "is-active")}>
        {l.label}
      </Link>
    );
  return (
    <nav aria-label="Main" className="flex items-center">
      {links.filter((l) => l.href !== "/").map((l) => (
        <div key={l.href} className="nav-service">
          <l.icon aria-hidden size={17} />{link(l)}
        </div>
      ))}
    </nav>
  );
}

function ActiveDesktopLinks() {
  return <DesktopLinks isActive={useIsActive()} />;
}

function MobileLinks({ onNavigate }: { onNavigate: () => void }) {
  const isActive = useIsActive();
  const links = useAllLinks();
  return (
    <>
      {links.map((l) => (
        <div key={l.href}>
          <Link href={l.href} onClick={onNavigate} aria-current={isActive(l.href) ? "page" : undefined} className={cx("flex items-center gap-3 rounded-xl px-3 py-3 text-[15px] font-semibold", isActive(l.href) ? "bg-[var(--brass-light)]/35 text-[var(--ink)] ring-1 ring-[var(--brass)]/30" : "text-[var(--ink)] hover:bg-[var(--paper)]")}>
            <l.icon className="size-5 text-[var(--brass)]" aria-hidden />
            {l.label}
          </Link>
          {l.href === "/search?type=package" && <div className="mobile-journeys">
            <Link onClick={onNavigate} href="/search?type=package&tags=Honeymoon">Journeys for two</Link>
            <Link onClick={onNavigate} href="/search?type=package&tags=Family">Family time</Link>
            <Link onClick={onNavigate} href="/search?type=package&saved=1">My shortlist</Link>
          </div>}

        </div>
      ))}
    </>
  );
}

function UserMenu({ name, onLogout }: { name: string; onLogout: () => void }) {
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

  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" className="flex items-center gap-2 rounded-full border border-[var(--ink)]/10 bg-white py-1.5 pl-1.5 pr-3 text-sm font-semibold hover:border-[var(--brass)]/40">
        <span className="flex size-7 items-center justify-center rounded-full bg-[var(--ink)] text-xs font-bold text-white" aria-hidden>
          {name.slice(0, 1).toUpperCase()}
        </span>
        <span className="hidden max-w-16 truncate min-[1100px]:inline">{name}</span>
        <ChevronDown className={cx("size-4 text-muted transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-[calc(100%+0.5rem)] z-50 w-52 overflow-hidden rounded-2xl border border-[var(--ink)]/10 bg-white p-1.5 shadow-lift">
          {[
            { href: "/bookings", label: "My reservations" },
            { href: "/account/requests", label: "Trip enquiries" },
            { href: "/account", label: "Profile & settings" },
            { href: "/rewards", label: "Fly Points" },
            { href: "/cart", label: "Cart" },
            { href: "/support", label: "Help centre" },
          ].map((l) => (
            <Link key={l.href} role="menuitem" href={l.href} onClick={() => setOpen(false)} className="block rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-[var(--paper)]">
              {l.label}
            </Link>
          ))}
          <button role="menuitem" onClick={onLogout} className="mt-1 flex w-full items-center gap-2 rounded-xl border-t border-[var(--ink)]/10 px-3 py-2.5 text-left text-sm font-medium text-danger hover:bg-danger-soft">
            <LogOut className="size-4" aria-hidden /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export function Navbar({ services = {} }: { services?: ServiceMap }) {
  const site = useSite();
  const match = linkVisible(services, "/trip-match");
  const { user, loading, logout } = useSession();
  const [open, setOpen] = useState(false);
  const firstName = user?.name?.split(" ")[0] ?? "Account";

  return (
     <Services.Provider value={services}>
      <header className="storefront-navbar flight-header sticky top-0 z-40">
        <div className="flight-bar flex items-center">
          <Link href="/" aria-label="Raah home" className="shrink-0">
            <Logo />
          </Link>
          <div className="navbar-links-wrap mr-auto hidden min-[1100px]:block">
            <Suspense fallback={<DesktopLinks isActive={() => false} />}>
              <ActiveDesktopLinks />
            </Suspense>
          </div>

          <div className="navbar-desktop-account hidden shrink-0 items-center gap-2 min-[1100px]:flex min-[1480px]:gap-2.5">
            <HeaderSearch />
            <Link href="/cart" aria-label="Cart" className="flex size-10 items-center justify-center rounded-full text-[var(--ink)]/75 ring-1 ring-[var(--ink)]/10 transition hover:text-[var(--ink)] hover:ring-[var(--brass)]/60">
              <ShoppingCart className="size-5" aria-hidden />
            </Link>
            {loading ? null : user ? (
              <UserMenu name={firstName} onLogout={logout} />
            ) : (
              <Link href="/login" aria-label="Sign in" className="flex h-10 items-center gap-2 whitespace-nowrap rounded-full px-2.5 text-sm font-semibold text-[var(--ink)] transition hover:text-[var(--brass)] min-[1480px]:px-3">
                <User className="size-5 text-[var(--brass)] min-[1480px]:size-4" aria-hidden /> <span className="hidden min-[1480px]:inline">Sign in</span>
              </Link>
            )}
            <Link href={match ? "/trip-match" : "/callback"} onClick={() => setOpen(false)} className="navbar-book hidden h-11 items-center gap-2 whitespace-nowrap rounded-full bg-[var(--ink)] px-5 text-sm font-bold uppercase tracking-wide text-white shadow-card transition hover:-translate-y-0.5 hover:bg-[var(--brass)] lg:inline-flex">
              <PlaneTakeoff size={17} aria-hidden /> {match ? "Find my trip" : "Talk to us"}
            </Link>
          </div>

          <div className="navbar-mobile-actions ml-auto flex items-center gap-1 min-[1100px]:hidden">
            {match && <Link href="/trip-match" className="flight-mobile-link" onClick={() => setOpen(false)}>Find my trip</Link>}
            <HeaderSearch />
            <Link href="/cart" aria-label="Cart" className="flex size-10 items-center justify-center rounded-full ring-1 ring-[var(--ink)]/10 hover:ring-[var(--brass)]/60">
              <ShoppingCart className="size-5" aria-hidden />
            </Link>
            <button className="flex size-10 items-center justify-center rounded-full hover:bg-[var(--paper)]" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen((o) => !o)}>
              {open ? <X className="size-6" aria-hidden /> : <Menu className="size-6" aria-hidden />}
            </button>
          </div>
        </div>

        {open && (
          <div id="mobile-menu" className="max-h-[calc(100dvh-68px)] overflow-y-auto border-t border-[var(--ink)]/10 bg-white min-[1100px]:hidden">
            <nav aria-label="Mobile" className="container-page space-y-1 py-3">
              <Suspense fallback={null}>
                <MobileLinks onNavigate={() => setOpen(false)} />
              </Suspense>
              <div className="my-2 border-t border-[var(--ink)]/10" />
              {loading ? null : user ? (
                <>
                  <Link href="/bookings" onClick={() => setOpen(false)} className="block rounded-xl px-3 py-3 text-[15px] font-semibold hover:bg-[var(--paper)]">
                    My reservations
                  </Link>
                  <Link href="/account/requests" onClick={() => setOpen(false)} className="block rounded-xl px-3 py-3 text-[15px] font-semibold hover:bg-[var(--paper)]">
                    Trip enquiries
                  </Link>
                  <Link href="/account" onClick={() => setOpen(false)} className="block rounded-xl px-3 py-3 text-[15px] font-semibold hover:bg-[var(--paper)]">
                    Profile & settings ({firstName})
                  </Link>
                  <button
                    onClick={() => {
                      setOpen(false);
                      logout();
                    }}
                    className="block w-full rounded-xl px-3 py-3 text-left text-[15px] font-semibold text-danger hover:bg-danger-soft"
                  >
                    Sign out
                  </button>
                </>
              ) : (
                <Link href="/login" onClick={() => setOpen(false)} className="block rounded-xl px-3 py-3 text-[15px] font-semibold hover:bg-[var(--paper)]">
                  Sign in
                </Link>
              )}
              <div className="grid grid-cols-2 gap-2 pt-2">
                {site.phoneHref && (
                  <a href={site.phoneHref} className="flex items-center justify-center gap-2 rounded-xl border border-[var(--ink)]/10 py-3 text-sm font-semibold">
                    <Phone className="size-4 text-[var(--brass)]" aria-hidden /> Call us
                  </a>
                )}
                {site.whatsappHref && (
                  <a href={site.whatsappHref} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 rounded-xl border border-[var(--ink)]/10 py-3 text-sm font-semibold">
                    <MessageCircle className="size-4 text-success" aria-hidden /> WhatsApp
                  </a>
                )}
              </div>
              <Link href={match ? "/trip-match" : "/callback"} onClick={() => setOpen(false)} className="mt-1 flex w-full items-center justify-center rounded-xl bg-[var(--ink)] px-5 py-3 text-sm font-bold uppercase tracking-wide text-white transition hover:bg-[var(--brass)]">
                {match ? "Find my trip" : "Talk to us"}
              </Link>
            </nav>
          </div>
        )}
      </header>
     </Services.Provider>
  );
}
