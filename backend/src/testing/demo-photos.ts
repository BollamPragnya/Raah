/**
 * Demo photography: crops of the storefront's own generated travel images (apps/customer-web/public/images, see the
 * *-generation.txt notes there), so demo screens show real-looking photos instead of placeholders. Demo use only.
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';

const IMAGES = resolve(__dirname, '../../../apps/customer-web/public/images');

interface Scene {
  file: string;
  /** Crop as fractions of the source: left, top, width, height. */
  crop: [number, number, number, number];
  alt: string;
}

export const DEMO_SCENES = {
  lagoon: { file: 'destinations-islands.png', crop: [0, 0, 1, 1], alt: 'Thatched villas over a turquoise lagoon, with palms along the beach' },
  villas: { file: 'destinations-islands.png', crop: [0.3, 0.3, 0.55, 0.45], alt: 'Over-water villas on stilts in clear turquoise water' },
  palmVilla: { file: 'destinations-islands.png', crop: [0.55, 0.05, 0.45, 0.7], alt: 'Palm trees and a thatched villa beside the lagoon' },
  beach: { file: 'india-goa.png', crop: [0, 0, 1, 1], alt: 'Palm-lined sandy beach with turquoise waves in Goa' },
  palms: { file: 'india-goa.png', crop: [0, 0, 0.55, 0.7], alt: 'Coconut palms leaning over the beach' },
  surf: { file: 'india-goa.png', crop: [0.3, 0.45, 0.7, 0.55], alt: 'Waves rolling onto golden sand' },
  coast: { file: 'india-goa.png', crop: [0.45, 0.3, 0.55, 0.5], alt: 'Green headland and open sea off the Goa coast' },
  temple: { file: 'destinations-india.png', crop: [0.25, 0.05, 0.6, 0.8], alt: 'Carved stone temple tower glowing at sunset' },
  riverSunset: { file: 'experiences-banner.png', crop: [0.5, 0, 0.5, 1], alt: 'Golden sunset over a river winding through green hills' },
  hills: { file: 'india-western-ghats.png', crop: [0, 0, 1, 1], alt: 'Sunrise over the misty green hills of the Western Ghats' },
  waterfall: { file: 'experiences-banner.png', crop: [0, 0, 0.42, 1], alt: 'Waterfalls tumbling down a forested cliff' },
} satisfies Record<string, Scene>;

export type DemoScene = keyof typeof DEMO_SCENES;

/** A 3:2 JPEG (1600x1067) cut from the scene's source image; a plain colour field when the image folder is missing. */
export async function demoPhoto(scene: DemoScene): Promise<Buffer> {
  const s: Scene = DEMO_SCENES[scene];
  const path = join(IMAGES, s.file);
  if (!existsSync(path)) return sharp({ create: { width: 1600, height: 1067, channels: 3, background: '#7fb8d6' } }).jpeg({ quality: 82 }).toBuffer();
  const meta = await sharp(path).metadata();
  const [l, t, w, h] = s.crop;
  const left = Math.round(l * meta.width!);
  const top = Math.round(t * meta.height!);
  const region = { left, top, width: Math.min(Math.round(w * meta.width!), meta.width! - left), height: Math.min(Math.round(h * meta.height!), meta.height! - top) };
  return sharp(path).extract(region).resize({ width: 1600, height: 1067, fit: 'cover', position: 'attention' }).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
}
