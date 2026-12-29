"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { BackLink } from "@/components/ui/kit";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Clock3, Heart, ImageIcon, Info, ListChecks, MapPin, Mountain, Route, Share2, ShieldCheck, Star, X, XCircle, Backpack } from "lucide-react";
import { Photo } from "@/components/common/media";
import { textOf } from "@/lib/format";
import type { ExperienceDetail, Media } from "@/types/api";
import "./kumara-trek-detail.css";

const tabs = [
  { id: "overview", label: "Overview", icon: Mountain },
  { id: "itinerary", label: "Itinerary", icon: Route },
  { id: "inclusions", label: "Inclusions", icon: ShieldCheck },
  { id: "exclusions", label: "Exclusions", icon: XCircle },
  { id: "carry", label: "Things to carry", icon: Backpack },
  { id: "info", label: "Important info", icon: Info },
] as const;
type Tab = typeof tabs[number]["id"];
const uploaded: Media = { id: "kumara-upload", url: "/images/kumara-parvatha-user.jpg", alt: "A trekker overlooking the mountains at Kumara Parvatha", width: 2048, height: 1536, variants: [] };

export function KumaraTrekDetail({ experience: e, booking, reviews }: { experience: ExperienceDetail; booking: ReactNode; reviews: ReactNode }) {
  const [active, setActive] = useState<Tab>("overview");
  const [selected, setSelected] = useState(0);
  const [saved, setSaved] = useState(false);
  const [shareMessage, setShareMessage] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const uid = useId();
  const gallery = [uploaded, ...(e.gallery ?? []).filter((item) => item.kind === "image" && !item.embed && !/google\.[^/]+\/search/.test(item.url))];
  const photo = gallery[selected] ?? uploaded;
  const callback = `/callback?interest=${encodeURIComponent(e.title)}&type=trek&id=${e.id}&url=${encodeURIComponent(`/experiences/${e.slug}`)}`;
  const description = textOf(e.description);
  const structured = e.description && typeof e.description === "object" && !Array.isArray(e.description) ? e.description as Record<string, unknown> : {};
  const items = (key: string) => Array.isArray(structured[key]) ? (structured[key] as unknown[]).map(textOf).filter(Boolean) : [];
  const movePhoto = (step: number) => setSelected((current) => (current + step + gallery.length) % gallery.length);
  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: e.title, url: window.location.href });
      else { await navigator.clipboard.writeText(window.location.href); setShareMessage("Link copied"); }
    } catch { setShareMessage("You can share this page using its address."); }
  }
  const missingDetails = (title: string) => <div className="kt-missing"><ListChecks size={25} /><h3>{title}</h3><p>Our team can confirm the details for your selected departure before you book.</p><Link href={callback}>Talk to a consultant <ChevronRight size={14} /></Link></div>;
  return <div className="kumara-trek-detail">
    <div className="kt-shell"><div className="mb-3.5"><BackLink href="/search?type=experience">Back to experiences</BackLink></div>
      <div className="kt-layout"><article className="kt-main">
        <header className="kt-hero"><Photo media={photo} priority className="kt-hero-image" /><div className="kt-shade" />
          <div className="kt-actions"><button type="button" aria-label={saved ? "Unsave trek" : "Save trek"} aria-pressed={saved} onClick={() => setSaved(!saved)}><Heart size={21} fill={saved ? "currentColor" : "none"} /></button><button type="button" aria-label="Share trek" onClick={share}><Share2 size={20} /></button></div>
          {shareMessage && <span role="status" className="kt-share-message">{shareMessage}</span>}
          <div className="kt-hero-content"><Link href={`/destinations/${e.destination.slug}`} className="kt-location"><MapPin size={18} /> {e.destination.name}</Link><h1>{e.title}</h1>{e.summary && <p className="kt-summary">{e.summary}</p>}
            <div className="kt-meta">{e.durationHours && <span><Clock3 /><span><strong>{e.durationHours} hours</strong><small>Experience duration</small></span></span>}<span><Mountain /><span><strong>Mountain escape</strong><small>{e.destination.name}</small></span></span>{e.tags[0] && <span><Route /><span><strong>{e.tags[0]}</strong><small>Experience type</small></span></span>}{e.ratingAvg !== null && e.ratingCount > 0 && <span><Star /><span><strong>{e.ratingAvg.toFixed(1)} ({e.ratingCount})</strong><small>Traveller rating</small></span></span>}</div>
          </div>
          {gallery.length > 1 && <button type="button" className="kt-next" aria-label="Next photo" onClick={() => movePhoto(1)}><ChevronRight /></button>}
          {gallery.length > 1 && <div className="kt-dots">{gallery.map((item, i) => <button key={item.id} type="button" aria-label={`Show photo ${i + 1}`} aria-pressed={selected === i} onClick={() => setSelected(i)} />)}</div>}
        </header>
        <div className="kt-thumbnails">{gallery.slice(0, 5).map((item, i) => <button key={item.id} type="button" className={selected === i ? "kt-selected" : ""} aria-label={`Select photo ${i + 1}`} aria-pressed={selected === i} onClick={() => setSelected(i)}><Photo media={item} className="kt-thumbnail" /></button>)}<button type="button" className="kt-all-photos" onClick={() => dialog.current?.showModal()}><ImageIcon size={22} /><span>View {gallery.length === 1 ? "photo" : "all photos"}</span><small>({gallery.length})</small></button></div>
        <section className="kt-content"><div className="kt-tabs" role="tablist" aria-label="Trek details">{tabs.map(({ id, label, icon: Icon }) => <button id={`${uid}-${id}-tab`} key={id} type="button" role="tab" aria-selected={active === id} aria-controls={`${uid}-panel`} tabIndex={active === id ? 0 : -1} onClick={() => setActive(id)} onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const i = tabs.findIndex((tab) => tab.id === active);
          const index = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (i + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
          setActive(tabs[index].id); document.getElementById(`${uid}-${tabs[index].id}-tab`)?.focus();
        }}><Icon size={15} />{label}</button>)}</div>
          <div className="kt-tab-panel" id={`${uid}-panel`} role="tabpanel" aria-labelledby={`${uid}-${active}-tab`} tabIndex={0}>
            {active === "overview" && <><h2>About <span>{e.title} Trek</span></h2><div className="kt-about"><div><p className="kt-description">{description || e.summary || "Discover this mountain experience with our travel team."}</p></div><dl className="kt-fact-box"><div><MapPin /><dt>Region</dt><dd>{e.destination.name}</dd></div>{e.durationHours && <div><Clock3 /><dt>Duration</dt><dd>{e.durationHours} hours</dd></div>}<div><Mountain /><dt>Experience</dt><dd>{e.tags[0] ?? "Trekking"}</dd></div><div><ShieldCheck /><dt>Departure dates</dt><dd>Select a live date</dd></div></dl></div>{(e.highlights?.length ?? 0) > 0 && <div className="kt-highlights"><h3>Along the way</h3>{e.highlights?.map((h) => <div key={h.name}><Check size={15} /><span><strong>{h.name}</strong>{h.description && <p>{h.description}</p>}</span></div>)}</div>}</>}
            {active === "itinerary" && <><h2>Your <span>trek itinerary</span></h2>{items("itinerary").length > 0 ? <ol className="kt-list">{items("itinerary").map((text, i) => <li key={i}><span className="kt-step">{i + 1}</span>{text}</li>)}</ol> : missingDetails("Get the departure itinerary")}{e.batches.length > 0 && <div className="kt-highlights"><h3>Published departures & pickup points</h3>{e.batches.map((batch) => <div key={batch.id}><Clock3 size={15} /><span><strong>{batch.label ?? batch.startDate}</strong><p>{batch.startDate}</p>{batch.pickupPoints.map((pickup) => <p key={pickup.id}>{pickup.name}{pickup.pickupTime ? ` · ${pickup.pickupTime}` : ""}</p>)}</span></div>)}</div>}</>}
            {(active === "inclusions" || active === "exclusions") && <><h2>{active === "inclusions" ? "What’s included" : "What’s excluded"}</h2>{items(active).length ? <ul className="kt-list">{items(active).map((text, i) => <li key={i}>{active === "inclusions" ? <Check size={17} /> : <X size={17} />}{text}</li>)}</ul> : missingDetails(`Confirm ${active} with our team`)}</>}
            {active === "carry" && <><h2>Things <span>to carry</span></h2><p className="kt-panel-intro">A suggested packing checklist. Confirm the departure-specific requirements with your trek coordinator.</p><ul className="kt-list">{["Comfortable trekking shoes with good grip", "Water bottle and a small daypack", "Rain protection and a warm layer", "Sun protection, a cap and personal essentials", "A torch, charged phone and power bank", "Valid photo ID and a bag to carry your litter back"].map((text) => <li key={text}><Check size={16} />{text}</li>)}</ul></>}
            {active === "info" && <><h2>Before <span>you go</span></h2><ul className="kt-list"><li><Info size={17} />Departure dates and seats are shown from live availability.</li><li><Info size={17} />Select a date and traveller count to see the final price, including applicable taxes.</li><li><Info size={17} />Confirm the route, permits, pickup arrangements and suitability with your trek coordinator.</li><li><Info size={17} />Weather and local conditions may affect the schedule. Ask about changes and cancellation terms before booking.</li></ul><Link className="kt-consult-inline" href={callback}>Ask a question <ChevronRight size={15} /></Link></>}
          </div>
        </section>
        {reviews}
      </article><aside className="kt-booking" id="book">{booking}<Link className="kt-consult" href={callback}>Talk to a consultant</Link></aside></div>
    </div>
    <dialog ref={dialog} className="kt-gallery-dialog" aria-label="Kumara Parvatha photos" onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}><div className="kt-dialog-inner"><button autoFocus type="button" className="kt-dialog-close" aria-label="Close gallery" onClick={() => dialog.current?.close()}><X /></button><Photo media={photo} className="kt-full-photo" /><div className="kt-gallery-controls"><button type="button" disabled={gallery.length < 2} aria-label="Previous photo" onClick={() => movePhoto(-1)}><ChevronLeft /></button><span>{selected + 1} / {gallery.length}</span><button type="button" disabled={gallery.length < 2} aria-label="Next photo" onClick={() => movePhoto(1)}><ChevronRight /></button></div></div></dialog>
  </div>;
}
