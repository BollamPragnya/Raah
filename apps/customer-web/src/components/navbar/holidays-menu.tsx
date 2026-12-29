"use client";
import { Building2, ChevronDown, X, Flame, Globe2, Heart, MapPin, MessageCircle, Search, Users, ArrowRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui/kit";
import "./holidays-menu.css";
import featured from "./featured-journeys.json";
import { locationSearchError, sanitiseLocationInput } from "@/components/common/travel-form-validation";

const slugify = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
type Item = { name: string; href: string };
type Trend = Item & { category: string; nights: number };
type Column = { heading: string; subtitle: string; icon: LucideIcon; tone: "blue" | "rose" | "green"; tag: string; items: Item[] };
type Menu = { id: string; label: string; icon: LucideIcon; columns: Column[]; trending: Trend[] };

const place = (name: string, tag = ""): Item => ({
  name,
  href: `/search?type=package&destination=${slugify(name === "Andaman" ? "Andaman Islands" : name)}${tag ? "&tags=" + encodeURIComponent(tag) : ""}`,
});
const trend = (key: keyof typeof featured, category: string): Trend => ({
  name: featured[key].title, category, nights: featured[key].days - 1, href: `/packages/${key}`,
});

const MENUS: Menu[] = [
  {
    id: "india", label: "Within India", icon: Building2,
    columns: [
      { heading: "Regional favourites", subtitle: "Top places loved by travellers", icon: MapPin, tone: "blue", tag: "Popular", items: ["Ladakh", "Spiti Valley", "Kashmir", "Kerala", "Andaman", "North East India", "Sikkim", "Meghalaya", "Rajasthan", "Himachal Pradesh", "Manali", "Uttarakhand", "Darjeeling"].map((n) => place(n)) },
      { heading: "Journeys for two", subtitle: "Romantic getaways for your special moments", icon: Heart, tone: "rose", tag: "Honeymoon", items: ["Kerala", "Kashmir", "Andaman", "Sikkim", "Meghalaya", "Rajasthan", "Ladakh", "Munnar", "Manali", "Shimla", "Darjeeling", "Nainital", "Ooty"].map((n) => place(n, "Honeymoon")) },
      { heading: "Family time", subtitle: "Fun, adventure and togetherness", icon: Users, tone: "green", tag: "Family", items: ["Kerala", "Kashmir", "Andaman", "Rajasthan", "Sikkim", "Meghalaya", "Ladakh", "Himachal Pradesh", "Manali", "Shimla", "Uttarakhand", "Darjeeling", "Ooty"].map((n) => place(n, "Family")) },
    ],
    trending: [trend("ladakh-bike-trip", "Adventure"), trend("spiti-bike-trip", "Adventure"), trend("kaziranga-wildlife-escape", "Wildlife"), trend("south-india-circuit", "Culture"), trend("golden-triangle-tour", "Culture"), trend("shimla-and-manali-holiday", "Mountain")],
  },
  {
    id: "international", label: "Around the world", icon: Globe2,
    columns: [
      { heading: "Longer stays", subtitle: "Big trips worth the journey", icon: MapPin, tone: "blue", tag: "Long Break", items: ["Europe", "Switzerland", "Italy", "France", "Turkey", "Iceland", "USA", "Norway", "Finland", "Kenya", "South Africa", "Japan", "Mauritius", "New Zealand", "Egypt", "Australia"].map((n) => place(n)) },
      { heading: "Quick breaks", subtitle: "Quick escapes of a few nights", icon: Users, tone: "green", tag: "Short Break", items: ["Dubai", "Thailand", "Singapore", "Bali", "Vietnam", "Malaysia", "Maldives", "Bhutan", "Sri Lanka", "Qatar"].map((n) => place(n)) },
      { heading: "Journeys for two", subtitle: "Romantic getaways for your special moments", icon: Heart, tone: "rose", tag: "Honeymoon", items: ["Bali", "Maldives", "Europe", "Switzerland", "Paris", "Turkey", "Dubai", "Thailand", "Singapore", "Vietnam", "Malaysia", "Japan", "Greece", "Mauritius", "Seychelles"].map((n) => place(n, "Honeymoon")) },
    ],
    trending: [trend("singapore-cruise-and-city-break", "Beach"), trend("masai-mara-safari", "Wildlife"), trend("scandinavia-highlights", "City"), trend("africa-safari-highlights", "Wildlife"), trend("philippines-island-holiday", "Beach"), trend("seychelles-island-holiday", "Beach"), trend("singapore-malaysia-and-thailand", "City"), trend("singapore-and-malaysia", "City"), trend("abu-dhabi-holiday", "City")],
  },
];

export function HolidaysMenu({ href, label, active }: { href: string; label: string; active: boolean }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState(MENUS[0].id);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", down); document.removeEventListener("keydown", key); };
  }, [open]);
  const menu = MENUS.find((m) => m.id === tab) ?? MENUS[0];
  const close = () => setOpen(false);
  const queryError = locationSearchError(query, true);
  const q = queryError ? "" : query.trim().toLowerCase();
  const match = (i: Item) => !q || i.name.toLowerCase().includes(q);
  const viewAll = (tag: string) => `${href}&tags=${encodeURIComponent(tag)}`;
  const groups = [
    ...menu.columns,
    { heading: "Featured routes", subtitle: "Go straight to a day-by-day itinerary", icon: Flame, tag: "Trending", items: menu.trending },
  ];
  const results = groups.map((group) => ({ ...group, items: group.items.filter(match) }));
  const closePanel = () => {
    close();
    box.current?.querySelector("button")?.focus();
  };

  return (
    <div ref={box} onKeyDown={(event) => {
      if (event.key === "Escape") closePanel();
    }} onBlur={(event) => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close();
    }}>
      <div className="relative">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
          aria-controls={open ? "holiday-directory" : undefined} className={cx("nav-item", (active || open) && "is-active")}>
          {label} <ChevronDown className={cx("size-3.5 transition-transform", open && "rotate-180")} aria-hidden />
        </button>
        {open && <span aria-hidden className="absolute left-0 top-full h-6 w-full" />}
      </div>
      {open && (
        <div className="hol-overlay">
          <section id="holiday-directory" aria-label="Browse holidays" className="hol-panel">
            <div className="hol-top">
              <div className="hol-regions" role="group" aria-label="Holiday type">
                {MENUS.map((m) => (
                  <button key={m.id} type="button" aria-pressed={tab === m.id} onClick={() => { setTab(m.id); setCategory(0); }}>
                    <m.icon size={18} aria-hidden />{m.label}
                  </button>
                ))}
              </div>
              <label className="hol-search">
                <Search size={19} aria-hidden />
                <input value={query} maxLength={200} onChange={(e) => setQuery(sanitiseLocationInput(e.target.value))}
                  placeholder="Search destinations or holiday types..." aria-label="Search holidays" aria-invalid={!!queryError} />
                {query && <button type="button" aria-label="Clear holiday search" onClick={() => setQuery("")}><X size={16} /></button>}
              </label>
              <button className="hol-close" type="button" aria-label="Close holidays" onClick={closePanel}><X size={20} /></button>
            </div>
            <div className="hol-body" data-region={tab}>
              <aside>
                <div className="hol-types" role="group" aria-label="Holiday categories">
                  {groups.map((group, index) => (
                    <button key={group.tag} type="button" aria-pressed={!q && category === index} onClick={() => { setCategory(index); setQuery(""); }}>
                      <group.icon size={19} aria-hidden />{group.heading}
                      <span>{results[index].items.length}</span>
                    </button>
                  ))}
                </div>
              </aside>
              <div className="hol-results" key={tab + category + query} aria-label="Holiday options" role="region" tabIndex={0}>
                {queryError && <p className="text-danger" role="alert">{queryError}</p>}
                {results.every((group) => !group.items.length) && <p role="status">No matches here. Try another destination or holiday type.</p>}
                {results.map((group, index) => {
                  if (q ? !group.items.length : category !== index) return null;
                  const trending = group.tag === "Trending";
                  return (
                    <section key={group.tag}>
                      <div className="hol-heading">
                        <div><h3>{group.heading}</h3><p>{group.subtitle}</p></div>
                        <Link prefetch={false} href={viewAll(group.tag)} onClick={close}>
                          {trending ? "See trending trips" : "Browse this theme"} <ArrowRight size={16} />
                        </Link>
                      </div>
                      <ul>
                        {group.items.map((item, i) => (
                          <li key={item.href}>
                            <Link prefetch={false} href={item.href} onClick={close}>
                              {trending && <b>{String(i + 1).padStart(2, "0")}</b>}
                              <span>{item.name}
                                {"category" in item ? <small>{(item as Trend).category} &middot; {(item as Trend).nights} nights</small> : null}
                              </span>
                              <ArrowRight size={16} aria-hidden />
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })}
              </div>
            </div>
            <div className="hol-help">
              <Link href={href} onClick={close}>Browse every itinerary <ArrowRight size={17} /></Link>
              <Link href="/callback" onClick={close}><MessageCircle size={17} /> Ask a trip planner</Link>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
