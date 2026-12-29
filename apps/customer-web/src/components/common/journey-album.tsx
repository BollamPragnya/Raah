"use client";

import { useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Photo } from "./media";
import type { Media } from "@/types/api";

export function JourneyAlbum({ photos, children }: { photos: Media[]; children: ReactNode }) {
  const [index, select] = useState(0);
  const count = photos.length + 1;
  function frame(i: number) {
    return i === 0 ? children : <Photo key={i} media={photos[i-1]} className="album-image" />;
  }
  const previews = [1,2].filter(offset => offset < count);

  return <div className="album" data-previews={previews.length} role="region" aria-label="Trip photographs">
    <div className="album-main">
      {frame(index)}
    {count > 1 && <div className="album-controls">
      <button aria-label="Previous photograph" onClick={() => select((index+count-1)%count)}><ChevronLeft /></button>
      <span aria-live="polite">{index+1} / {count}</span>
      <button aria-label="Next photograph" onClick={() => select((index+1)%count)}><ChevronRight /></button>
    </div>}
    </div>
    {previews.map(offset => {
      const next = (index + offset) % count;
      return <div key={offset} className="album-preview">
        {frame(next)}
        <button type="button" aria-label={`Show photograph ${next+1}`} onClick={() => select(next)} />
      </div>;
    })}
  </div>;
}
