/** Reviewed place photography used by the explorer-photo seed before its Commons search fallback. */
export interface ExplorerPlaceImage {
  destinationSlug: string;
  place: string;
  title: string;
  url: string;
  width: number;
  source: string;
  author: string;
  license: 'Unsplash License';
  licenseUrl: string;
}

export const EXPLORER_PLACE_IMAGES: readonly ExplorerPlaceImage[] = [
  {
    destinationSlug: 'kenya',
    place: 'Diani Beach',
    title: 'People standing on white sand beach during daytime',
    url: 'https://images.unsplash.com/photo-1602579350028-3b6e757e379c?auto=format&fit=crop&w=1920&q=85',
    width: 1920,
    source: 'https://unsplash.com/photos/people-standing-on-white-sand-beach-during-daytime-c_g1U0XKiFg',
    author: 'Timothy K',
    license: 'Unsplash License',
    licenseUrl: 'https://unsplash.com/license',
  },
  {
    destinationSlug: 'new-zealand',
    place: 'Milford Sound',
    title: 'A large mountain next to a body of water',
    url: 'https://images.unsplash.com/photo-1659862371682-bd8c8d1ef3cb?auto=format&fit=crop&w=1920&q=85',
    width: 1920,
    source: 'https://unsplash.com/photos/a-large-mountain-next-to-a-body-of-water-bLzAEm-BNWQ',
    author: 'Marek Piwnicki',
    license: 'Unsplash License',
    licenseUrl: 'https://unsplash.com/license',
  },
  {
    destinationSlug: 'norway',
    place: 'Tromsø',
    title: 'Aurora borealis over Ersfjord, Tromsø',
    url: 'https://images.unsplash.com/photo-1560185678-759b5712a60e?auto=format&fit=crop&w=1920&q=85',
    width: 1920,
    source: 'https://unsplash.com/photos/aurora-borealis-vPg790ZGCCM',
    author: 'Bjørn Are With Andreassen',
    license: 'Unsplash License',
    licenseUrl: 'https://unsplash.com/license',
  },
] as const;

const key = (destinationSlug: string, place: string): string => `${destinationSlug}:${place.normalize('NFC').toLocaleLowerCase('en')}`;
const BY_PLACE = new Map(EXPLORER_PLACE_IMAGES.map((image) => [key(image.destinationSlug, image.place), image]));

export function explorerPlaceImage(destinationSlug: string, place: string): ExplorerPlaceImage | undefined {
  return BY_PLACE.get(key(destinationSlug, place));
}

/** External variants keep the same photograph and only ask the provider for an appropriate output width. */
export function explorerImageAtWidth(url: string, width: number): string {
  const parsed = new URL(url);
  if (parsed.hostname === 'images.unsplash.com') parsed.searchParams.set('w', String(width));
  else parsed.pathname = parsed.pathname.replace(/\/\d+px-/, `/${width}px-`);
  return parsed.toString();
}
