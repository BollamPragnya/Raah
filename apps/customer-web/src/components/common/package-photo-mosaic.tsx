"use client";
import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Images, X } from "lucide-react";
import { Photo } from "./media";
import { packagePhotos } from "@/lib/package-photos";
import type { PackageDetail } from "@/types/api";

export function PackagePhotoMosaic({ p }: { p: PackageDetail }) {
  const photos = packagePhotos(p);
  const [active, setActive] = useState(0);
  const [selected, setSelected] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const count = Math.max(1, photos.length);
  const move = (direction: number) => setActive(i => (i + direction + count) % count);
  const moveGallery = (direction: number) => setSelected(i => (i + direction + count) % count);
  function open(index: number) { setSelected(index); dialog.current?.showModal(); }
  const current = photos[selected];
  return <>
    <section className="pm-mosaic" aria-label={`${p.title} photographs`}>
      <div className="pm-tile pm-tile-0 pm-main-carousel">
        <button className="pm-main-open" type="button" aria-label={`Open ${photos[active]?.caption || p.title} image`} onClick={() => open(active)}><Photo media={photos[active]} seed={p.slug} priority className="pm-photo" /></button>
        {photos.length > 1 && <><button className="pm-prev" type="button" aria-label="Previous package photo" onClick={() => move(-1)}><ChevronLeft /></button><button className="pm-next" type="button" aria-label="Next package photo" onClick={() => move(1)}><ChevronRight /></button><div className="pm-main-dots">{photos.map((photo, i) => <button key={photo.url} type="button" aria-label={`Show package photo ${i + 1}`} aria-pressed={i === active} onClick={() => setActive(i)} />)}</div></>}
        <span className="pm-main-caption" aria-live="polite">{photos[active]?.caption || photos[active]?.alt || p.destination.name}</span>
      </div>
      {[0, 1, 2, 3].map((i) => <button key={i} className={`pm-tile pm-tile-${i + 1}`} type="button" aria-label={i === 3 ? `View all ${photos.length} package images` : `View ${photos[i % count]?.caption || p.destination.name}`} onClick={() => open(i % count)}><Photo media={photos[i % count]} seed={`${p.slug}-${i}`} className="pm-photo" />{i < 3 ? <span className="pm-label">{photos[i % count]?.caption || "Explore the destination"}</span> : <span className="pm-view-all"><Images size={18} />View All Images ({photos.length})</span>}</button>)}
    </section>
    <div className="pm-preview-strip" aria-label="Package image previews">{photos.map((photo, i) => <button key={photo.url} type="button" aria-pressed={i === active} onClick={() => setActive(i)}><Photo media={photo} className="pm-preview-photo" /><span>{photo.caption || photo.alt || `Photo ${i + 1}`}</span></button>)}</div>
    <dialog ref={dialog} className="pm-dialog" aria-label={`${p.title} image gallery`} onKeyDown={e => { if (e.key === "ArrowLeft") moveGallery(-1); if (e.key === "ArrowRight") moveGallery(1); }} onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <div className="pm-dialog-top"><h2>{p.title}</h2><button type="button" aria-label="Close photo gallery" onClick={() => dialog.current?.close()}><X /></button></div>
      <div className="pm-stage"><Photo media={current} className="pm-full-photo" />{photos.length > 1 && <><button className="pm-prev" aria-label="Previous gallery photo" onClick={() => moveGallery(-1)}><ChevronLeft /></button><button className="pm-next" aria-label="Next gallery photo" onClick={() => moveGallery(1)}><ChevronRight /></button></>}</div>
      <div className="pm-caption" aria-live="polite"><strong>{current?.caption || current?.alt || p.destination.name}</strong><span>{selected + 1} / {photos.length}</span></div>
      {current?.source && <p className="pm-credit"><a href={current.source} target="_blank" rel="noreferrer">{current.author || "Image source"}</a> · <a href={current.licenseUrl} target="_blank" rel="noreferrer">{current.license}</a> · Resized and cropped for display</p>}
      <div className="pm-filmstrip">{photos.map((photo, i) => <button key={photo.url} type="button" aria-label={`Show gallery photo ${i + 1}`} aria-pressed={i === selected} onClick={() => setSelected(i)}><Photo media={photo} className="pm-thumb" /></button>)}</div>
    </dialog>
  </>;
}
