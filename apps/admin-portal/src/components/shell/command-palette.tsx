"use client";

import {
  BadgePercent,
  Calculator,
  CalendarClock,
  ClipboardCheck,
  Compass,
  CornerDownLeft,
  CreditCard,
  FileText,
  Inbox,
  LayoutGrid,
  LifeBuoy,
  Luggage,
  Megaphone,
  Plane,
  Receipt,
  Search,
  ShieldAlert,
  Ship,
  Sparkles,
  Star,
  Tag,
  Ticket,
  UserRound,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { api } from "@/lib/api";
import { cx } from "@/components/ui/kit";

interface PageItem {
  type: "page";
  id: string;
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
  category: "Operations" | "Content" | "Finance" | "Settings" | "Partners";
  keywords: string[];
}

interface ActionItem {
  type: "action";
  id: string;
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
}

interface BookingResult {
  id: string;
  ref: string;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  status: string;
  totalPaise: number;
  createdAt: string;
}

interface LeadResult {
  id: string;
  reference: string;
  name: string;
  email: string | null;
  phone: string | null;
  destinationInterest: string | null;
  status: string;
  createdAt: string;
}

interface OfferResult {
  id: string;
  service: string;
  title: string;
  couponCode: string | null;
  highlight: string | null;
  status: string;
}

interface CatalogueResult {
  id: string;
  type: "package" | "cruise" | "experience" | "event";
  title: string;
  destination?: string;
  basePricePaise: number;
  status: string;
  href: string;
}

interface UserResult {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  kind: string;
  roles: string[];
}

interface OmniApiResponse {
  bookings: BookingResult[];
  leads: LeadResult[];
  offers: OfferResult[];
  catalogue: CatalogueResult[];
  users: UserResult[];
}

const PAGES: PageItem[] = [
  {
    type: "page",
    id: "page-offers",
    title: "Promotions & Offers",
    description: "Manage discount campaigns & coupons across all 9 travel services",
    href: "/offers",
    icon: BadgePercent,
    category: "Finance",
    keywords: ["offers", "promotions", "discounts", "coupons", "promo", "deals", "packages", "flights", "hotels", "cruises", "cabs"],
  },
  {
    type: "page",
    id: "page-package-offers",
    title: "Catalogue Markdowns",
    description: "Manage catalogue base price markdowns on holidays, cruises & experiences",
    href: "/offers?tab=markdowns",
    icon: Tag,
    category: "Finance",
    keywords: ["markdowns", "packages", "cruises", "experiences", "pricing", "discounts"],
  },
  {
    type: "page",
    id: "page-bookings",
    title: "Bookings",
    description: "Search, view, manage, and modify customer reservations",
    href: "/bookings",
    icon: Plane,
    category: "Operations",
    keywords: ["bookings", "reservations", "trips", "orders", "tickets", "pnr"],
  },
  {
    type: "page",
    id: "page-leads",
    title: "Leads & Quotes",
    description: "CRM trip requests, customized quotes, and follow-ups",
    href: "/leads",
    icon: UsersRound,
    category: "Operations",
    keywords: ["leads", "crm", "quotes", "inquiries", "consultants", "custom trip"],
  },
  {
    type: "page",
    id: "page-tasks",
    title: "Operations Tasks",
    description: "Daily ops checklist, ticketing, vouchers, and pending workflows",
    href: "/ops-tasks",
    icon: ClipboardCheck,
    category: "Operations",
    keywords: ["tasks", "ops", "checklist", "ticketing", "vouchers", "todo", "workflow"],
  },
  {
    type: "page",
    id: "page-pricing",
    title: "Pricing Rules & Margins",
    description: "Service markups, channel commissions, and discount caps",
    href: "/pricing",
    icon: Calculator,
    category: "Finance",
    keywords: ["pricing", "markup", "margin", "rules", "commissions", "tax", "rates"],
  },
  {
    type: "page",
    id: "page-popups",
    title: "Promo Popups",
    description: "Storefront promotional modals and discount banners",
    href: "/promo-popups",
    icon: Megaphone,
    category: "Content",
    keywords: ["popups", "banners", "modals", "announcements", "campaigns"],
  },
  {
    type: "page",
    id: "page-fraud",
    title: "Fraud & Risk Review",
    description: "High-risk transactions, velocity checks, and card reviews",
    href: "/fraud",
    icon: ShieldAlert,
    category: "Operations",
    keywords: ["fraud", "risk", "security", "chargebacks", "suspicious", "review"],
  },
  {
    type: "page",
    id: "page-dashboard",
    title: "Executive Dashboard",
    description: "Live revenue metrics, booking volume, and real-time status",
    href: "/dashboard",
    icon: LayoutGrid,
    category: "Operations",
    keywords: ["dashboard", "metrics", "analytics", "stats", "overview", "kpi"],
  },
  {
    type: "page",
    id: "page-packages",
    title: "Holiday Packages",
    description: "Curated holiday itineraries, day plans, and pricing",
    href: "/catalogue/packages",
    icon: Luggage,
    category: "Content",
    keywords: ["packages", "holidays", "itineraries", "tours", "trips"],
  },
  {
    type: "page",
    id: "page-experiences",
    title: "Experiences & Activities",
    description: "Sightseeing, adventure tours, and local experiences",
    href: "/catalogue/experiences",
    icon: Compass,
    category: "Content",
    keywords: ["experiences", "activities", "tours", "sightseeing", "things to do"],
  },
  {
    type: "page",
    id: "page-events",
    title: "Events & Concerts",
    description: "Concerts, festivals, sports events, and passes",
    href: "/catalogue/events",
    icon: Ticket,
    category: "Content",
    keywords: ["events", "concerts", "festivals", "sports", "tickets", "shows"],
  },
  {
    type: "page",
    id: "page-reviews",
    title: "Customer Reviews",
    description: "Verified customer feedback, ratings, and media moderation",
    href: "/reviews",
    icon: Star,
    category: "Operations",
    keywords: ["reviews", "ratings", "feedback", "testimonials", "moderation"],
  },
  {
    type: "page",
    id: "page-staff",
    title: "Staff & Permissions",
    description: "Team accounts, role assignments, and console permissions",
    href: "/staff",
    icon: UserRound,
    category: "Settings",
    keywords: ["staff", "users", "team", "roles", "permissions", "employees", "admins"],
  },
  {
    type: "page",
    id: "page-shifts",
    title: "Consultant Shifts",
    description: "Agent shift schedules, online availability, and CRM routing",
    href: "/consultants",
    icon: CalendarClock,
    category: "Settings",
    keywords: ["consultants", "shifts", "routing", "availability", "agents"],
  },
  {
    type: "page",
    id: "page-finance-settings",
    title: "Finance Settings & Taxes",
    description: "GST rules, invoicing details, and supported currencies",
    href: "/finance-settings",
    icon: Receipt,
    category: "Finance",
    keywords: ["finance", "tax", "gst", "currency", "invoicing", "billing"],
  },
  {
    type: "page",
    id: "page-inbox",
    title: "Support Inbox",
    description: "Customer WhatsApp, web chat, and live conversations",
    href: "/inbox",
    icon: Inbox,
    category: "Operations",
    keywords: ["inbox", "chat", "whatsapp", "messages", "conversations"],
  },
  {
    type: "page",
    id: "page-support",
    title: "Support Tickets",
    description: "Customer service tickets, complaints, and escalations",
    href: "/support",
    icon: LifeBuoy,
    category: "Operations",
    keywords: ["support", "helpdesk", "tickets", "issues", "complaints"],
  },
  {
    type: "page",
    id: "page-templates",
    title: "Notification Templates",
    description: "WhatsApp, SMS, and email transaction templates",
    href: "/templates",
    icon: FileText,
    category: "Content",
    keywords: ["templates", "sms", "email", "notifications", "whatsapp"],
  },
  {
    type: "page",
    id: "page-loyalty",
    title: "Fly Points Loyalty",
    description: "Customer reward balances, earn ratios, and point redemptions",
    href: "/loyalty",
    icon: Sparkles,
    category: "Finance",
    keywords: ["loyalty", "points", "rewards", "fly points", "cashback"],
  },
];

const ACTIONS: ActionItem[] = [
  {
    type: "action",
    id: "act-create-offer",
    title: "Create Service Offer / Coupon",
    description: "Publish promotional pricing or discounts across any of the 9 travel services",
    href: "/offers",
    icon: BadgePercent,
  },
  {
    type: "action",
    id: "act-new-lead",
    title: "New Customer Inquiry",
    description: "Log a phone or email trip inquiry and assign a travel consultant",
    href: "/leads",
    icon: UsersRound,
  },
  {
    type: "action",
    id: "act-pricing-rule",
    title: "Add Pricing Rule",
    description: "Set margin or markup multipliers for flights, hotels, or packages",
    href: "/pricing",
    icon: Calculator,
  },
  {
    type: "action",
    id: "act-promo-popup",
    title: "Launch Promo Popup",
    description: "Show targeted discount banners or welcome modals on storefront",
    href: "/promo-popups",
    icon: Megaphone,
  },
  {
    type: "action",
    id: "act-add-staff",
    title: "Add Staff Member",
    description: "Invite a new ops manager, consultant, finance, or support agent",
    href: "/staff",
    icon: UserRound,
  },
];

type UnifiedItem =
  | { kind: "page"; item: PageItem; href: string }
  | { kind: "action"; item: ActionItem; href: string }
  | { kind: "booking"; item: BookingResult; href: string }
  | { kind: "lead"; item: LeadResult; href: string }
  | { kind: "offer"; item: OfferResult; href: string }
  | { kind: "catalogue"; item: CatalogueResult; href: string }
  | { kind: "user"; item: UserResult; href: string };

export function CommandPalette({
  open,
  onClose,
  anchorRef,
}: {
  open: boolean;
  onClose: () => void;
  anchorRef?: React.RefObject<HTMLElement | null>;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number } | null>(null);

  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [apiResults, setApiResults] = useState<OmniApiResponse>({
    bookings: [],
    leads: [],
    offers: [],
    catalogue: [],
    users: [],
  });
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Calculate position right at the anchor search bar
  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      if (anchorRef?.current) {
        const rect = anchorRef.current.getBoundingClientRect();
        const screenW = window.innerWidth;
        if (screenW < 640) {
          setCoords({
            top: 8,
            left: 8,
            width: screenW - 16,
          });
        } else {
          const desiredWidth = Math.max(rect.width, 620);
          const maxLeft = screenW - desiredWidth - 16;
          setCoords({
            top: Math.max(8, rect.top - 2),
            left: Math.max(12, Math.min(rect.left, maxLeft)),
            width: Math.min(desiredWidth, screenW - 24),
          });
        }
      } else {
        const screenW = window.innerWidth;
        const w = Math.min(620, screenW - 24);
        setCoords({
          top: 14,
          left: Math.max(12, (screenW - w) / 2),
          width: w,
        });
      }
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition);
    };
  }, [open, anchorRef]);

  // Focus input on open & clear state
  useEffect(() => {
    if (open) {
      setQuery("");
      setDebouncedQuery("");
      setApiResults({
        bookings: [],
        leads: [],
        offers: [],
        catalogue: [],
        users: [],
      });
      setActiveIndex(0);
      const timer = setTimeout(() => inputRef.current?.focus(), 50);
      return () => clearTimeout(timer);
    }
  }, [open]);

  // Debounce user typing
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 180);
    return () => clearTimeout(timer);
  }, [query]);

  // Fetch backend omni search when debounced query is >= 2 chars
  useEffect(() => {
    if (!open || debouncedQuery.length < 2) {
      setApiResults({
        bookings: [],
        leads: [],
        offers: [],
        catalogue: [],
        users: [],
      });
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);

    api<OmniApiResponse>("admin/search/omni", {
      query: { q: debouncedQuery },
    })
      .then((res) => {
        if (active) {
          setApiResults(res);
          setActiveIndex(0);
        }
      })
      .catch(() => {
        if (active) {
          setApiResults({
            bookings: [],
            leads: [],
            offers: [],
            catalogue: [],
            users: [],
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, debouncedQuery]);

  // Filter local pages based on query
  const matchedPages = useMemo(() => {
    if (!query.trim()) {
      // Default: top 6 most accessed pages
      return PAGES.slice(0, 6);
    }
    const q = query.trim().toLowerCase();
    return PAGES.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.keywords.some((k) => k.toLowerCase().includes(q))
    ).slice(0, 5);
  }, [query]);

  // Filter local actions based on query
  const matchedActions = useMemo(() => {
    if (!query.trim()) return ACTIONS.slice(0, 4);
    const q = query.trim().toLowerCase();
    return ACTIONS.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q)
    ).slice(0, 3);
  }, [query]);

  // Unified items list for arrow navigation
  const unifiedItems: UnifiedItem[] = useMemo(() => {
    const items: UnifiedItem[] = [];

    // Pages
    for (const p of matchedPages) {
      items.push({ kind: "page", item: p, href: p.href });
    }

    // Actions
    for (const a of matchedActions) {
      items.push({ kind: "action", item: a, href: a.href });
    }

    // Offers
    for (const off of apiResults.offers) {
      items.push({ kind: "offer", item: off, href: "/offers" });
    }

    // Bookings
    for (const b of apiResults.bookings) {
      items.push({
        kind: "booking",
        item: b,
        href: `/bookings?q=${encodeURIComponent(b.ref)}`,
      });
    }

    // Leads
    for (const l of apiResults.leads) {
      items.push({
        kind: "lead",
        item: l,
        href: `/leads?q=${encodeURIComponent(l.reference)}`,
      });
    }

    // Catalogue
    for (const c of apiResults.catalogue) {
      items.push({ kind: "catalogue", item: c, href: c.href });
    }

    // Users
    for (const u of apiResults.users) {
      items.push({ kind: "user", item: u, href: "/staff" });
    }

    return items;
  }, [matchedPages, matchedActions, apiResults]);

  // Navigate to selected item
  const selectItem = useCallback(
    (item: UnifiedItem) => {
      onClose();
      router.push(item.href);
    },
    [onClose, router]
  );

  // Keyboard controls
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) =>
        prev < unifiedItems.length - 1 ? prev + 1 : 0
      );
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) =>
        prev > 0 ? prev - 1 : unifiedItems.length - 1
      );
      return;
    }

    if (e.key === "Enter") {
      e.preventDefault();
      const target = unifiedItems[activeIndex];
      if (target) {
        selectItem(target);
      }
    }
  };

  // Scroll active item into view
  useEffect(() => {
    if (!listRef.current) return;
    const activeEl = listRef.current.querySelector(
      `[data-index="${activeIndex}"]`
    );
    if (activeEl) {
      activeEl.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [activeIndex]);

  if (!open || !mounted) return null;

  let currentItemCounter = 0;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Admin Command Palette"
      className="fixed inset-0 z-50 bg-black/25 backdrop-blur-[1px] animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          position: "fixed",
          top: coords ? `${coords.top}px` : "14px",
          left: coords ? `${coords.left}px` : "50%",
          width: coords ? `${coords.width}px` : "min(620px, calc(100vw - 24px))",
          transform: coords ? "none" : "translateX(-50%)",
        }}
        className="overflow-hidden rounded-2xl border border-border bg-white shadow-2xl transition-all animate-in fade-in zoom-in-95 duration-100"
        onKeyDown={handleKeyDown}
      >
        {/* Search Input Bar */}
        <div className="flex items-center gap-3 border-b border-border px-4 py-3 bg-white">
          <Search className="size-4 sm:size-5 text-primary shrink-0" aria-hidden />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search bookings, leads, offers, catalogue, pages or actions..."
            className="w-full bg-transparent text-[14px] font-medium text-foreground outline-none placeholder:text-muted/70"
          />
          {loading && (
            <span
              className="size-4 shrink-0 animate-spin rounded-full border-2 border-primary border-t-transparent"
              aria-label="Searching..."
            />
          )}
          {query && !loading && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="p-1 rounded-md text-muted hover:text-foreground hover:bg-surface-2 transition"
              aria-label="Clear query"
            >
              <X size={16} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="hidden sm:inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-muted bg-white border border-border rounded-md shadow-xs hover:text-foreground transition"
          >
            ESC
          </button>
        </div>

        {/* Results Body */}
        <div
          ref={listRef}
          className="max-h-[62vh] overflow-y-auto p-2 divide-y divide-border/60 scrollbar-thin"
        >
          {/* 1. Pages & Navigation */}
          {matchedPages.length > 0 && (
            <div className="py-2 first:pt-0">
              <div className="px-3 py-1.5 text-[11px] font-bold tracking-wider text-muted uppercase">
                {query.trim() ? "Pages & Tools" : "Quick Navigation"}
              </div>
              <div className="space-y-0.5">
                {matchedPages.map((p) => {
                  const idx = currentItemCounter++;
                  const isSelected = activeIndex === idx;
                  const Icon = p.icon;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-index={idx}
                      onClick={() => selectItem({ kind: "page", item: p, href: p.href })}
                      onMouseEnter={() => setActiveIndex(idx)}
                      className={cx(
                        "flex w-full items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition text-sm",
                        isSelected
                          ? "bg-primary text-white shadow-xs"
                          : "text-foreground hover:bg-surface-2"
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={cx(
                            "flex size-8 shrink-0 items-center justify-center rounded-lg border transition",
                            isSelected
                              ? "bg-white/20 border-white/30 text-white"
                              : "bg-surface-2 border-border text-primary"
                          )}
                        >
                          <Icon size={16} />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{p.title}</div>
                          <div
                            className={cx(
                              "text-xs truncate",
                              isSelected ? "text-white/80" : "text-muted"
                            )}
                          >
                            {p.description}
                          </div>
                        </div>
                      </div>
                      <span
                        className={cx(
                          "shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-md",
                          isSelected
                            ? "bg-white/20 text-white"
                            : "bg-surface-2 text-muted"
                        )}
                      >
                        {p.category}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 2. Offers & Coupons */}
          {apiResults.offers.length > 0 && (
            <div className="py-2">
              <div className="px-3 py-1.5 text-[11px] font-bold tracking-wider text-muted uppercase flex items-center gap-1.5">
                <Tag size={13} className="text-primary" />
                <span>Service Offers & Coupons ({apiResults.offers.length})</span>
              </div>
              <div className="space-y-0.5">
                {apiResults.offers.map((off) => {
                  const idx = currentItemCounter++;
                  const isSelected = activeIndex === idx;
                  return (
                    <button
                      key={off.id}
                      type="button"
                      data-index={idx}
                      onClick={() =>
                        selectItem({
                          kind: "offer",
                          item: off,
                          href: "/offers",
                        })
                      }
                      onMouseEnter={() => setActiveIndex(idx)}
                      className={cx(
                        "flex w-full items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition text-sm",
                        isSelected
                          ? "bg-primary text-white shadow-xs"
                          : "text-foreground hover:bg-surface-2"
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={cx(
                            "flex size-8 shrink-0 items-center justify-center rounded-lg border transition font-bold text-xs uppercase",
                            isSelected
                              ? "bg-white/20 border-white/30 text-white"
                              : "bg-amber-50 border-amber-200 text-amber-700"
                          )}
                        >
                          %
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold truncate flex items-center gap-2">
                            <span>{off.title}</span>
                            {off.couponCode && (
                              <span
                                className={cx(
                                  "text-[11px] font-mono font-bold px-1.5 py-0.2 rounded border",
                                  isSelected
                                    ? "bg-white/20 border-white/40 text-white"
                                    : "bg-amber-100 border-amber-300 text-amber-900"
                                )}
                              >
                                {off.couponCode}
                              </span>
                            )}
                          </div>
                          <div
                            className={cx(
                              "text-xs truncate",
                              isSelected ? "text-white/80" : "text-muted"
                            )}
                          >
                            Service: <span className="capitalize">{off.service}</span> •{" "}
                            {off.highlight || "Active promotional deal"}
                          </div>
                        </div>
                      </div>
                      <span
                        className={cx(
                          "shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-md",
                          isSelected
                            ? "bg-white/20 text-white"
                            : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        )}
                      >
                        {off.status}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. Bookings */}
          {apiResults.bookings.length > 0 && (
            <div className="py-2">
              <div className="px-3 py-1.5 text-[11px] font-bold tracking-wider text-muted uppercase flex items-center gap-1.5">
                <Plane size={13} className="text-primary" />
                <span>Bookings ({apiResults.bookings.length})</span>
              </div>
              <div className="space-y-0.5">
                {apiResults.bookings.map((b) => {
                  const idx = currentItemCounter++;
                  const isSelected = activeIndex === idx;
                  const formattedTotal = `₹${(b.totalPaise / 100).toLocaleString("en-IN")}`;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      data-index={idx}
                      onClick={() =>
                        selectItem({
                          kind: "booking",
                          item: b,
                          href: `/bookings?q=${encodeURIComponent(b.ref)}`,
                        })
                      }
                      onMouseEnter={() => setActiveIndex(idx)}
                      className={cx(
                        "flex w-full items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition text-sm",
                        isSelected
                          ? "bg-primary text-white shadow-xs"
                          : "text-foreground hover:bg-surface-2"
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={cx(
                            "flex size-8 shrink-0 items-center justify-center rounded-lg border transition",
                            isSelected
                              ? "bg-white/20 border-white/30 text-white"
                              : "bg-blue-50 border-blue-200 text-blue-700"
                          )}
                        >
                          <Plane size={15} />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold truncate flex items-center gap-2">
                            <span className="font-mono">{b.ref}</span>
                            {b.contactName && (
                              <span
                                className={cx(
                                  "font-normal text-xs",
                                  isSelected ? "text-white/90" : "text-foreground"
                                )}
                              >
                                • {b.contactName}
                              </span>
                            )}
                          </div>
                          <div
                            className={cx(
                              "text-xs truncate",
                              isSelected ? "text-white/80" : "text-muted"
                            )}
                          >
                            {b.contactPhone || b.contactEmail || "Direct Booking"} •{" "}
                            {formattedTotal}
                          </div>
                        </div>
                      </div>
                      <span
                        className={cx(
                          "shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-md",
                          isSelected
                            ? "bg-white/20 text-white"
                            : "bg-surface-2 text-foreground border border-border"
                        )}
                      >
                        {b.status}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 4. Leads */}
          {apiResults.leads.length > 0 && (
            <div className="py-2">
              <div className="px-3 py-1.5 text-[11px] font-bold tracking-wider text-muted uppercase flex items-center gap-1.5">
                <UsersRound size={13} className="text-primary" />
                <span>Leads & CRM ({apiResults.leads.length})</span>
              </div>
              <div className="space-y-0.5">
                {apiResults.leads.map((l) => {
                  const idx = currentItemCounter++;
                  const isSelected = activeIndex === idx;
                  return (
                    <button
                      key={l.id}
                      type="button"
                      data-index={idx}
                      onClick={() =>
                        selectItem({
                          kind: "lead",
                          item: l,
                          href: `/leads?q=${encodeURIComponent(l.reference)}`,
                        })
                      }
                      onMouseEnter={() => setActiveIndex(idx)}
                      className={cx(
                        "flex w-full items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition text-sm",
                        isSelected
                          ? "bg-primary text-white shadow-xs"
                          : "text-foreground hover:bg-surface-2"
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={cx(
                            "flex size-8 shrink-0 items-center justify-center rounded-lg border transition",
                            isSelected
                              ? "bg-white/20 border-white/30 text-white"
                              : "bg-purple-50 border-purple-200 text-purple-700"
                          )}
                        >
                          <UsersRound size={15} />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold truncate flex items-center gap-2">
                            <span>{l.name || "Inquiry"}</span>
                            <span
                              className={cx(
                                "font-mono text-xs",
                                isSelected ? "text-white/70" : "text-muted"
                              )}
                            >
                              ({l.reference})
                            </span>
                          </div>
                          <div
                            className={cx(
                              "text-xs truncate",
                              isSelected ? "text-white/80" : "text-muted"
                            )}
                          >
                            {l.destinationInterest
                              ? `Interested in ${l.destinationInterest} • `
                              : ""}
                            {l.phone || l.email || "No contact"}
                          </div>
                        </div>
                      </div>
                      <span
                        className={cx(
                          "shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-md",
                          isSelected
                            ? "bg-white/20 text-white"
                            : "bg-purple-50 text-purple-800 border border-purple-200"
                        )}
                      >
                        {l.status}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 5. Catalogue Items */}
          {apiResults.catalogue.length > 0 && (
            <div className="py-2">
              <div className="px-3 py-1.5 text-[11px] font-bold tracking-wider text-muted uppercase flex items-center gap-1.5">
                <Luggage size={13} className="text-primary" />
                <span>Catalogue Products ({apiResults.catalogue.length})</span>
              </div>
              <div className="space-y-0.5">
                {apiResults.catalogue.map((cat) => {
                  const idx = currentItemCounter++;
                  const isSelected = activeIndex === idx;
                  const formattedPrice = `₹${(cat.basePricePaise / 100).toLocaleString("en-IN")}`;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      data-index={idx}
                      onClick={() =>
                        selectItem({
                          kind: "catalogue",
                          item: cat,
                          href: cat.href,
                        })
                      }
                      onMouseEnter={() => setActiveIndex(idx)}
                      className={cx(
                        "flex w-full items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition text-sm",
                        isSelected
                          ? "bg-primary text-white shadow-xs"
                          : "text-foreground hover:bg-surface-2"
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={cx(
                            "flex size-8 shrink-0 items-center justify-center rounded-lg border transition font-bold text-xs uppercase",
                            isSelected
                              ? "bg-white/20 border-white/30 text-white"
                              : "bg-teal-50 border-teal-200 text-teal-700"
                          )}
                        >
                          {cat.type[0]}
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{cat.title}</div>
                          <div
                            className={cx(
                              "text-xs truncate capitalize",
                              isSelected ? "text-white/80" : "text-muted"
                            )}
                          >
                            {cat.type} • {cat.destination || "Worldwide"} • {formattedPrice}
                          </div>
                        </div>
                      </div>
                      <span
                        className={cx(
                          "shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-md",
                          isSelected
                            ? "bg-white/20 text-white"
                            : "bg-surface-2 text-muted"
                        )}
                      >
                        {cat.status}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 6. Quick Actions */}
          {matchedActions.length > 0 && (
            <div className="py-2">
              <div className="px-3 py-1.5 text-[11px] font-bold tracking-wider text-muted uppercase">
                Quick Actions
              </div>
              <div className="space-y-0.5">
                {matchedActions.map((a) => {
                  const idx = currentItemCounter++;
                  const isSelected = activeIndex === idx;
                  const Icon = a.icon;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      data-index={idx}
                      onClick={() => selectItem({ kind: "action", item: a, href: a.href })}
                      onMouseEnter={() => setActiveIndex(idx)}
                      className={cx(
                        "flex w-full items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition text-sm",
                        isSelected
                          ? "bg-primary text-white shadow-xs"
                          : "text-foreground hover:bg-surface-2"
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={cx(
                            "flex size-8 shrink-0 items-center justify-center rounded-lg border transition",
                            isSelected
                              ? "bg-white/20 border-white/30 text-white"
                              : "bg-accent-soft border-accent/20 text-accent"
                          )}
                        >
                          <Icon size={16} />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{a.title}</div>
                          <div
                            className={cx(
                              "text-xs truncate",
                              isSelected ? "text-white/80" : "text-muted"
                            )}
                          >
                            {a.description}
                          </div>
                        </div>
                      </div>
                      <span
                        className={cx(
                          "shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-md",
                          isSelected
                            ? "bg-white/20 text-white"
                            : "bg-accent/10 text-accent"
                        )}
                      >
                        Action
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Empty State */}
          {query.trim().length >= 2 &&
            !loading &&
            matchedPages.length === 0 &&
            matchedActions.length === 0 &&
            apiResults.bookings.length === 0 &&
            apiResults.leads.length === 0 &&
            apiResults.offers.length === 0 &&
            apiResults.catalogue.length === 0 &&
            apiResults.users.length === 0 && (
              <div className="py-12 text-center">
                <Search className="size-8 mx-auto text-muted/50 mb-3" />
                <p className="text-sm font-semibold text-foreground">
                  No matching results for &ldquo;{query}&rdquo;
                </p>
                <p className="text-xs text-muted max-w-sm mx-auto mt-1">
                  Try searching by booking reference (BK-...), lead name, phone number,
                  coupon code (e.g. FLY2500), service name or page title.
                </p>
              </div>
            )}
        </div>

        {/* Footer shortcuts helper */}
        <div className="flex items-center justify-between border-t border-border px-4 py-2.5 bg-surface-2/40 text-[11.5px] text-muted">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 font-mono text-[10px] font-semibold bg-white border border-border rounded shadow-2xs">
                ↑
              </kbd>
              <kbd className="px-1.5 py-0.5 font-mono text-[10px] font-semibold bg-white border border-border rounded shadow-2xs">
                ↓
              </kbd>
              <span>to navigate</span>
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 font-mono text-[10px] font-semibold bg-white border border-border rounded shadow-2xs flex items-center gap-0.5">
                <CornerDownLeft size={10} /> Enter
              </kbd>
              <span>to select</span>
            </span>
          </div>
          <div className="text-xs font-medium text-primary">Raah Omnisearch</div>
        </div>
      </div>
    </div>,
    document.body
  );
}

