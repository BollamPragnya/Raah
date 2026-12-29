import { Star } from "lucide-react";
import type { Media } from "@/types/api";
import { cx } from "@/components/ui/kit";
import { LoopVideo } from "./loop-video";

interface Palette {
  sky: [string, string];
  sun: string;
  hills: [string, string, string];
  peaks: boolean;
}

const PALETTES: Palette[] = [
  { sky: ["#8fd3f4", "#e6f6fd"], sun: "#fff2c4", hills: ["#a9dbee", "#68b7d9", "#2f93bd"], peaks: false }, // ocean
  { sky: ["#ffb48a", "#ffe9d6"], sun: "#fff3c2", hills: ["#f7b29b", "#e98a86", "#c4608f"], peaks: true }, // sunset
  { sky: ["#b7e6d2", "#effaf3"], sun: "#fffbd6", hills: ["#98d6b3", "#58b78b", "#2c9068"], peaks: true }, // forest
  { sky: ["#ffdca0", "#fff6e3"], sun: "#ffffff", hills: ["#f5c985", "#e5a95a", "#c98536"], peaks: false }, // dunes
  { sky: ["#b9b6f2", "#ece9fb"], sun: "#fff0f5", hills: ["#aaa5e4", "#837dd0", "#5f58b4"], peaks: true }, // dusk
  { sky: ["#c9e1f4", "#f2f8fd"], sun: "#ffffff", hills: ["#bad3e8", "#8db4d5", "#5f94bf"], peaks: true }, // alpine
];

const hash = (s: string): number => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h;
};

/** A calm illustrated landscape, picked deterministically from `seed`, shown until real photography is uploaded. */
export function ScenicPlaceholder({ seed = "", className }: { seed?: string; className?: string }) {
  const h = hash(seed);
  const p = PALETTES[h % PALETTES.length]!;
  const flip = (h >> 3) % 2 === 1;
  const sunX = 70 + (h % 260);
  return (
    <div aria-hidden className={cx("relative overflow-hidden", className)} style={{ background: `linear-gradient(180deg, ${p.sky[0]} 0%, ${p.sky[1]} 100%)` }}>
      <svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 size-full">
        <g transform={flip ? "translate(400 0) scale(-1 1)" : undefined}>
          <circle cx={sunX} cy="78" r="52" fill={p.sun} opacity="0.35" />
          <circle cx={sunX} cy="78" r="30" fill={p.sun} opacity="0.95" />
          {p.peaks ? (
            <path d="M-20 205 L62 128 L118 186 L186 118 L262 200 L322 138 L420 205 V300 H-20Z" fill={p.hills[0]} />
          ) : (
            <path d="M0 192 C60 150 120 152 180 186 S300 206 400 162 V300 H0Z" fill={p.hills[0]} />
          )}
          <path d="M0 228 C70 192 140 204 212 228 S330 232 400 206 V300 H0Z" fill={p.hills[1]} />
          <path d="M0 264 C80 242 170 252 250 268 S360 264 400 250 V300 H0Z" fill={p.hills[2]} />
        </g>
      </svg>
    </div>
  );
}

/**
 * Some catalogue photos are hosted on Wikimedia, which sets tracking cookies with every image. Asking for those
 * without credentials makes the browser drop the cookies; it sends CORS headers, so the photos still load.
 * Only its hosts are listed: any other host would need CORS headers of its own, or its photos would stop loading.
 */
export const imageCrossOrigin = (url: string | null | undefined): "anonymous" | undefined =>
  url && /^https:\/\/[^/]+\.wikimedia\.org\//.test(url) ? "anonymous" : undefined;

/**
 * A Wikimedia thumbnail ("…/1280px-Name.jpg") is also served at 500 and 960 px wide. Offering all three lets the browser
 * take the smallest one that still fills the space (and the sharper ones on high-density screens), instead of always
 * downloading the 1280 px file for a card a quarter of that width. Only the sizes Wikimedia publishes are used, and never
 * one wider than the file already in use.
 */
export function wikimediaSrcSet(url: string | null | undefined): string | undefined {
  const m = url?.match(/^(https:\/\/thumb\.wikimedia\.org\/wikipedia\/commons\/thumb\/.+\/)(\d+)px-([^?]+)(\?.*)?$/);
  if (!m) return undefined;
  const [, base, width, name, query = ""] = m;
  const max = Number(width);
  const steps = [500, 960, 1280].filter((w) => w < max);
  if (steps.length === 0) return undefined;
  return [...steps.map((w) => `${base}${w}px-${name}${query} ${w}w`), `${url} ${max}w`].join(", ");
}

/**
 * The holiday photos kept in public/images/holidays are 1000 px wide, but a card shows them about 300 px wide. Next resizes
 * them on request (at its default quality), so the browser can take a 384 or 640 px copy for a card and the original where
 * more pixels are needed (high-density screens). Any other address is left alone.
 */
export function holidayPhotoSrcSet(url: string | null | undefined): string | undefined {
  if (!url || !/^\/images\/holidays\/[A-Za-z0-9_-]+\.webp$/.test(url)) return undefined;
  const at = (w: number) => `/_next/image?url=${encodeURIComponent(url)}&w=${w}&q=75 ${w}w`;
  return `${at(384)}, ${at(640)}, ${url} 1000w`;
}

// Local copies of the same catalogue photographs. Credits are in public/images/india-credits.json.
const localThumbnails: Record<string, string> = {
  "Leh%2C_Streets%2C_Ladakh%2C_India.jpg": "ladakh-0",
  "JRV_SHAM_WAN_SHAN_WORK.JPG": "ladakh-1",
  "Nubra_Valley_2.jpg": "ladakh-2",
  "Pangong_Tso_2.jpg": "india-ladakh",
  "Hemis_Monastery_02.jpg": "ladakh-4",
  "En_route_Nubra_Valley_from_Leh%2C_Ladakh%2C_India_%282015%29.jpg": "ladakh-5",
};

function catalogueThumbnail(url: string) {
  if (!url.startsWith("https://thumb.wikimedia.org/wikipedia/commons/thumb/")) return;
  return localThumbnails[url.split("/")[8]];
}

/** A catalogue image with responsive WebP sources, a looping video for processed video media, or an illustrated landscape when there is none. */
export function Photo({ media, className, priority, seed, play }: { media: Media | null | undefined; className?: string; priority?: boolean; seed?: string; /** For a video: false keeps it on its poster (a hidden layer). */ play?: boolean }) {
  if (!media) return <ScenicPlaceholder seed={seed} className={className} />;
  if (media.loops?.length) return <LoopVideo key={media.id} media={media} className={className} priority={priority} play={play} />;
  const thumbnail = catalogueThumbnail(media.url);
  if (thumbnail && !priority) {
    // eslint-disable-next-line @next/next/no-img-element -- pre-sized local WebP
    return <img src={`/images/${thumbnail}.webp`} alt={media.alt ?? ""} loading="lazy" className={cx("object-cover", className)} />;
  }
  // A hero (priority) can be as wide as the screen, which `sizes` below does not say, so it keeps the full-size file.
  const own = media.variants.map((v) => `${v.webp} ${v.width}w`).join(", ");
  const wiki = !own && !priority ? wikimediaSrcSet(media.url) : undefined;
  const local = !own && !priority ? holidayPhotoSrcSet(media.url) : undefined;
  const srcSet = own || wiki || local || "";
  return (
    // eslint-disable-next-line @next/next/no-img-element -- catalogue media is served (and resized) by the CDN
    <img
      src={media.url}
      crossOrigin={imageCrossOrigin(media.url)}
      srcSet={srcSet || undefined}
      // A tall box cropped from a wide photo needs more pixels than its width alone suggests, so the Wikimedia files get a more generous hint.
      sizes={wiki ? "(min-width: 1024px) 50vw, 100vw" : "(min-width: 1024px) 33vw, 100vw"}
      alt={media.alt ?? ""}
      width={media.width ?? undefined}
      height={media.height ?? undefined}
      loading={priority ? "eager" : "lazy"}
      className={cx("object-cover", className)}
    />
  );
}

/** Rating chip in the style travellers expect: a solid score with the review count beside it. */
export function Stars({ avg, count }: { avg: number | null | undefined; count?: number }) {
  if (!avg) return <span className="inline-flex items-center rounded-md bg-surface-2 px-1.5 py-0.5 text-xs font-semibold text-muted">New</span>;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <span className="inline-flex items-center gap-0.5 rounded-md bg-primary px-1.5 py-0.5 text-xs font-bold text-primary-fg" aria-label={`Rated ${avg.toFixed(1)} out of 5`}>
        <Star className="size-3 fill-current" aria-hidden />
        {avg.toFixed(1)}
      </span>
      {count !== undefined && <span className="text-xs text-muted">({count})</span>}
    </span>
  );
}
