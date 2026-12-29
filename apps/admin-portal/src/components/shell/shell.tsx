"use client";
import "./admin-theme.css";
import "./portal-ui.css";
import {
  Ticket,
  BadgePercent,
  ChevronDown,
  Sparkles,
  Crown,
  ChevronRight,
  Compass,
  FileText,
  Receipt,
  Newspaper,
  KeyRound,
  LogOut,
  MapPin,
  Menu,
  MessageSquareText,
  Plane,
  ShieldCheck,
  X,
  CalendarClock,
  ClipboardCheck,
  BedDouble,
  Bell,
  Building2,
  Calculator,
  ChartColumn,
  CreditCard,
  Inbox,
  LayoutGrid,
  LifeBuoy,
  Megaphone,
  Luggage,
  ScrollText,
  Search,
  ShieldAlert,
  Ship,
  Star,
  UserRound,
  UsersRound,
  Landmark,
  Landmark as FinanceIcon,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { cx } from "@/components/ui/kit";
import { useSession } from "@/hooks/use-session";
import { useValidatedSearch } from "@/hooks/use-validated-search";
import { api } from "@/lib/api";
import { statusLabel } from "@/lib/format";
import { useSiteAccess } from "@/lib/site-access";
import { splitWorkspace, workspacesFor, type Workspace } from "@/lib/workspaces";
import { AdminSectionContext } from "./admin-section-context";
import { CommandPalette } from "./command-palette";

export interface NavItem {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string; size?: number }>;
  /** Roles that see this entry. The API enforces the same rules; this only hides dead ends. */
  roles: string[];
}

const ALL_STAFF = ["ADMIN", "OPS_MANAGER", "CONSULTANT", "SUPPORT_AGENT", "FINANCE", "CONTENT_EDITOR"];
const INBOX_STAFF = ["ADMIN", "OPS_MANAGER", "CONSULTANT", "SUPPORT_AGENT"];

/** `group` feeds page breadcrumbs; `title` is the sidebar heading. */
export const NAV: Array<{ group: string; title: string; items: NavItem[] }> = [
  {
    group: "Operations",
    title: "Workspace",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutGrid, roles: ["ADMIN", "OPS_MANAGER", "FINANCE"] },
      { href: "/inbox", label: "Inbox", icon: Inbox, roles: INBOX_STAFF },
      { href: "/bookings", label: "Bookings", icon: Plane, roles: ["ADMIN", "OPS_MANAGER", "CONSULTANT", "SUPPORT_AGENT", "FINANCE"] },
      { href: "/leads", label: "Leads", icon: UsersRound, roles: ["ADMIN", "OPS_MANAGER", "CONSULTANT"] },
      { href: "/ops-tasks", label: "Operations tasks", icon: ClipboardCheck, roles: ["ADMIN", "OPS_MANAGER"] },
      { href: "/support", label: "Support", icon: LifeBuoy, roles: ["ADMIN", "OPS_MANAGER", "SUPPORT_AGENT"] },
      { href: "/reviews", label: "Reviews", icon: Star, roles: ["ADMIN", "OPS_MANAGER", "SUPPORT_AGENT"] },
      { href: "/fraud", label: "Fraud review", icon: ShieldAlert, roles: ["ADMIN", "OPS_MANAGER", "FINANCE"] },
    ],
  },
  {
    group: "Partners",
    title: "Partners",
    items: [
      { href: "/tenants", label: "Businesses", icon: Building2, roles: ["ADMIN", "FINANCE"] },
      { href: "/territories", label: "Territories", icon: Building2, roles: ["ADMIN", "FINANCE", "OPS_MANAGER"] },
      { href: "/commission-rules", label: "Commission rules", icon: CreditCard, roles: ["ADMIN", "FINANCE"] },
      { href: "/agreements", label: "Agreements", icon: FileText, roles: ["ADMIN", "FINANCE"] },
      { href: "/partner-pricing", label: "Partner pricing", icon: CreditCard, roles: ["ADMIN", "FINANCE"] },
      { href: "/subscription-plans", label: "Subscription plans", icon: CreditCard, roles: ["ADMIN", "FINANCE"] },
      { href: "/billing", label: "Billing", icon: Receipt, roles: ["ADMIN", "FINANCE"] },
      { href: "/financial-reports", label: "Financial reports", icon: ChartColumn, roles: ["ADMIN", "FINANCE"] },
      { href: "/tenant-payouts", label: "Partner payouts", icon: Landmark, roles: ["ADMIN", "FINANCE"] },
    ],
  },
  {
    group: "Finance",
    title: "Finance",
    items: [
      { href: "/payments", label: "Payments", icon: CreditCard, roles: ["ADMIN", "OPS_MANAGER", "FINANCE"] },
      { href: "/pricing", label: "Pricing rules", icon: Calculator, roles: ["ADMIN", "FINANCE"] },
      { href: "/offers", label: "Offers & Promotions", icon: BadgePercent, roles: ["ADMIN", "FINANCE", "CONTENT_EDITOR"] },
      { href: "/finance-settings", label: "Finance settings", icon: FinanceIcon, roles: ["ADMIN", "FINANCE"] },
      { href: "/reports", label: "Reports", icon: ChartColumn, roles: ["ADMIN", "OPS_MANAGER", "FINANCE"] },
      { href: "/loyalty", label: "Fly Points", icon: Sparkles, roles: ["ADMIN", "FINANCE", "SUPPORT_AGENT"] },
    ],
  },
  {
    group: "Content",
    title: "Content",
    items: [
      { href: "/catalogue/packages", label: "Packages", icon: Luggage, roles: ["ADMIN", "CONTENT_EDITOR"] },
      { href: "/promo-popups", label: "Promo popups", icon: Megaphone, roles: ["ADMIN", "CONTENT_EDITOR"] },
      { href: "/catalogue/experiences", label: "Experiences", icon: Compass, roles: ["ADMIN", "CONTENT_EDITOR"] },
      { href: "/catalogue/events", label: "Events", icon: Ticket, roles: ["ADMIN", "CONTENT_EDITOR"] },
      { href: "/catalogue/destinations", label: "Destinations", icon: MapPin, roles: ["ADMIN", "CONTENT_EDITOR"] },
      { href: "/catalogue/pages", label: "Pages", icon: FileText, roles: ["ADMIN", "CONTENT_EDITOR"] },
      { href: "/templates", label: "Message templates", icon: MessageSquareText, roles: ["ADMIN", "OPS_MANAGER", "CONTENT_EDITOR"] },
    ],
  },
  {
    group: "Settings",
    title: "Settings",
    items: [
      { href: "/staff", label: "Staff", icon: UserRound, roles: ["ADMIN", "OPS_MANAGER"] },
      { href: "/consultants", label: "Consultant shifts", icon: CalendarClock, roles: ["ADMIN", "OPS_MANAGER"] },
      { href: "/audit", label: "Audit log", icon: ScrollText, roles: ["ADMIN", "OPS_MANAGER"] },
      { href: "/site-access", label: "Services & access", icon: KeyRound, roles: ["ADMIN"] },
      { href: "/profile", label: "My profile", icon: UserRound, roles: ALL_STAFF },
      { href: "/security", label: "Security (2FA)", icon: ShieldCheck, roles: ALL_STAFF },
    ],
  },
];

const isActive = (path: string, href: string) => path === href || path.startsWith(`${href}/`);
const initials = (name: string) => name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "ST";

function UserMenu({ name, email, roles, photo, onLogout, current }: { name: string; email: string | null; roles: string[]; photo?: string | null; onLogout: () => void; current?: Workspace }) {
  const switchTo = workspacesFor(roles);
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
  const role = roles.includes("ADMIN") || roles.includes("SUPER_ADMIN") ? "Administrator" : statusLabel(roles[0] ?? "STAFF");

  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" className="admin-user-button">
        <span className="admin-avatar" aria-hidden>{photo ? (
          // Uploads can live on any storage host, so next/image's allow-list does not apply.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" />
        ) : initials(name)}</span>
        <span className="admin-user-text">{name}<small>{role}</small></span>
        <ChevronDown className={cx("size-4 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-[calc(100%+0.5rem)] z-50 w-64 overflow-hidden rounded-2xl border border-border bg-surface p-1.5 shadow-lift">
          <Link href="/profile" onClick={() => setOpen(false)} className="block rounded-xl border-b border-border px-3 pb-3 pt-2 hover:bg-primary-soft">
            <p className="truncate font-bold">{name}</p>
            {email && <p className="truncate text-xs text-muted">{email}</p>}
            <p className="mt-2 flex flex-wrap gap-1">
              {roles.map((r) => (
                <span key={r} className="rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary-ink">
                  {statusLabel(r)}
                </span>
              ))}
            </p>
          </Link>
          {switchTo.length > 1 && (
            <div className="border-b border-border py-1.5">
              <p className="px-3 pb-1 pt-1.5 text-[11px] font-bold uppercase tracking-wider text-muted">Switch workspace</p>
              {switchTo.map((w) => (
                <a key={w.slug} role="menuitem" href={`/${w.slug}${w.home}`} aria-current={w.slug === current?.slug ? "true" : undefined} className={cx("flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium hover:bg-primary-soft", w.slug === current?.slug && "text-primary-ink")}>
                  {w.label}
                  {w.slug === current?.slug && <span className="text-xs text-primary">Current</span>}
                </a>
              ))}
            </div>
          )}
          <Link role="menuitem" href="/profile" onClick={() => setOpen(false)} className="mt-1 flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-primary-soft">
            <UserRound className="size-4 text-primary" aria-hidden /> My profile
          </Link>
          <Link role="menuitem" href="/security" onClick={() => setOpen(false)} className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-primary-soft">
            <KeyRound className="size-4 text-primary" aria-hidden /> Security (2FA)
          </Link>
          <button role="menuitem" onClick={onLogout} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-danger hover:bg-danger-soft">
            <LogOut className="size-4" aria-hidden /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

const noSubscribe = () => () => {};

/** Whether the desktop sidebar is tucked away. Kept in memory and mirrored to localStorage, which may be blocked. */
let sidebarState: boolean | undefined;
const sidebarListeners = new Set<() => void>();
const subscribeSidebar = (cb: () => void) => {
  sidebarListeners.add(cb);
  return () => void sidebarListeners.delete(cb);
};
const sidebarHidden = (): boolean => {
  if (sidebarState === undefined) {
    try {
      sidebarState = localStorage.getItem("admin-sidebar") === "hidden";
    } catch {
      sidebarState = false;
    }
  }
  return sidebarState;
};
const setSidebarHidden = (value: boolean) => {
  sidebarState = value;
  try {
    localStorage.setItem("admin-sidebar", value ? "hidden" : "open");
  } catch {}
  sidebarListeners.forEach((cb) => cb());
};

/** Searches bookings, leads, offers, catalogue & pages. Ctrl/⌘ K opens the Command Palette from anywhere. */
export function TopSearch() {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const mac = useSyncExternalStore(noSubscribe, () => /Mac|iPhone|iPad/.test(navigator.platform), () => false);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        role="search"
        onClick={() => setOpen(true)}
        className="admin-top-search text-left cursor-pointer transition hover:border-primary/50"
        aria-label="Search bookings, leads, offers, catalogue or type a page (Ctrl K)"
      >
        <Search size={17} aria-hidden className="shrink-0 text-muted" />
        <span className="flex-1 min-w-0 truncate text-xs sm:text-[13px] text-muted select-none">
          Search bookings, leads, offers, catalogue, pages or actions...
        </span>
        <kbd aria-hidden className="shrink-0">{mac ? "⌘K" : "Ctrl K"}</kbd>
      </button>

      <CommandPalette open={open} onClose={() => setOpen(false)} anchorRef={buttonRef} />
    </>
  );
}

/** Pages opened from inside another page (not in the menu), so the breadcrumb still says where you are. */
const DEEP_PAGES: Array<{ re: RegExp; group: string; label: string }> = [
  { re: /^\/stays\/[^/]+\/rates/, group: "Content", label: "Rate calendar" },
];

export function Shell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { workspace, rest: path } = splitWorkspace(usePathname());
  const { user, loading, can, logout } = useSession();
  const [open, setOpen] = useState(false);
  // Desktop: the sidebar can be tucked away to give pages the full width. Remembered per browser.
  const hidden = useSyncExternalStore(subscribeSidebar, sidebarHidden, () => false);
  const toggleMenu = () => {
    if (window.matchMedia("(min-width: 1024px)").matches) setSidebarHidden(!hidden);
    else setOpen((o) => !o);
  };
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const inboxAllowed = can(...INBOX_STAFF);
  const inbox = useQuery({ queryKey: ["shell-open-conversations"], queryFn: () => api<unknown[]>("ops/inbox/conversations", { query: { status: "OPEN" } }), enabled: Boolean(user) && inboxAllowed, refetchInterval: 60_000 });
  const openChats = inbox.data?.length ?? 0;

  // The cookie gate only knows some tab has signed in; a tab with no session of its own goes to sign-in.
  useEffect(() => {
    if (!loading && !user) window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }, [loading, user]);

  // Keep people inside a workspace they hold the role for; unprefixed addresses go to their default one.
  const allowed = user ? workspacesFor(user.roles) : [];
  const inside = !!workspace && allowed.some((w) => w.slug === workspace.slug);
  useEffect(() => {
    if (loading || !user || inside || !allowed[0]) return;
    router.replace(`/${allowed[0].slug}${workspace ? allowed[0].home : path}`);
  });
  const prefix = workspace ? `/${workspace.slug}` : "";

  // Services the business has switched off, and tabs the admin has hidden for this role, drop out of the menu.
  const access = useSiteAccess();
  const rolesInPlay = workspace ? [workspace.role] : (user?.roles ?? []);
  const superAdmin = Boolean(user?.roles.includes("SUPER_ADMIN"));
  const baseAllowed = (i: NavItem) => (workspace ? i.roles.includes(workspace.role) : can(...i.roles));
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => access.allowed(i, rolesInPlay, superAdmin, baseAllowed(i))) })).filter((g) => g.items.length > 0);
  const here = NAV.flatMap((g) => g.items.map((i) => ({ group: g.group, item: i }))).find(({ item }) => isActive(path, item.href));
  const switchedOff = Boolean(here && baseAllowed(here.item) && !access.allowed(here.item, rolesInPlay, superAdmin, true));
  const crumb = here ? { group: here.group, label: here.item.label } : DEEP_PAGES.find((d) => d.re.test(path));

  return (
    <div className="admin-shell min-h-screen lg:grid" data-collapsed={hidden}>
      {open && <button type="button" aria-label="Close menu" className="fixed inset-0 z-30 bg-foreground/40 backdrop-blur-[1px] lg:hidden" onClick={() => setOpen(false)} />}

      <aside id="admin-sidebar" className={cx("admin-sidebar fixed inset-y-0 left-0 z-40 flex w-72 flex-col transition-transform duration-200 lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:w-auto lg:translate-x-0", open ? "translate-x-0" : "-translate-x-full")}>
        <div className="admin-brand-row">
          <Link href="/" aria-label="Ops home" className="admin-brand" onClick={() => setOpen(false)}>
            <Image className="admin-brand-logo" src="/raah-logo.svg" alt="Raah" width={180} height={52} priority />
          </Link>
        </div>
        <nav aria-label="Main" className="admin-nav">
          {groups.map((g) => (
            <div key={g.group} className="admin-nav-group">
              <button type="button" className="admin-nav-group-toggle" aria-expanded={!collapsed.includes(g.group)} aria-controls={`nav-${g.group.toLowerCase()}`} onClick={() => setCollapsed((current) => current.includes(g.group) ? current.filter((name) => name !== g.group) : [...current, g.group])}>{g.title}<ChevronDown size={13} aria-hidden /></button>
              <div id={`nav-${g.group.toLowerCase()}`} hidden={collapsed.includes(g.group)}>
                {g.items.map((i) => (
                  <Link key={i.href} href={i.href} title={i.label} aria-label={i.label} onClick={() => setOpen(false)} aria-current={isActive(path, i.href) ? "page" : undefined}>
                    <i.icon size={19} aria-hidden />
                    <span>{i.label}</span>
                    {i.href === "/inbox" && openChats > 0 && <span className="admin-nav-count" aria-label={`${openChats} open conversations`}>{openChats > 99 ? "99+" : openChats}</span>}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </nav>
      </aside>

      <div className="min-w-0">
        <header className="admin-topbar">
          <button type="button" className="admin-icon-button" aria-label="Toggle menu" aria-expanded={open || !hidden} aria-controls="admin-sidebar" onClick={toggleMenu}>
            <Menu className="size-5" aria-hidden />
          </button>
          <TopSearch />
          <div className="admin-topbar-end">
            {inboxAllowed && (
              <Link href="/inbox" className="admin-icon-button admin-bell" aria-label={openChats ? `Inbox, ${openChats} open conversations` : "Inbox"}>
                <Bell size={19} aria-hidden />
                {openChats > 0 && <span aria-hidden />}
              </Link>
            )}
            {user && <UserMenu name={user.name ?? user.email ?? "Staff"} email={user.email} roles={user.roles} photo={user.avatarUrl} onLogout={logout} />}
          </div>
        </header>
        <main className="admin-main w-full"><AdminSectionContext.Provider value={crumb?.group}>{switchedOff ? <p role="status" className="mx-auto max-w-md py-24 text-center text-muted">This section is switched off. An administrator can turn it back on under Settings, Services &amp; access.</p> : children}</AdminSectionContext.Provider></main>
      </div>
    </div>
  );
}
