/** What a review may carry: photos and short video reels, checked by their bytes, never by name or header alone. */

export type MediaKind = 'REEL' | 'PHOTO';

export const MEDIA_LIMITS: Record<MediaKind, { maxBytes: number; mimes: string[] }> = {
  REEL: { maxBytes: 30 * 1024 * 1024, mimes: ['video/mp4', 'video/webm'] },
  PHOTO: { maxBytes: 5 * 1024 * 1024, mimes: ['image/jpeg', 'image/png', 'image/webp'] },
};
export const MAX_MEDIA_PER_REVIEW = 3;
export const EXT: Record<string, string> = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

const startsWith = (b: Buffer, sig: number[], at = 0): boolean => sig.every((x, i) => b[at + i] === x);

/** The real type of the file, from its first bytes. */
export function sniff(b: Buffer): string | undefined {
  if (b.length < 12) return undefined;
  if (startsWith(b, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  if (startsWith(b, [0x66, 0x74, 0x79, 0x70], 4)) return 'video/mp4'; // "ftyp" box
  if (startsWith(b, [0x1a, 0x45, 0xdf, 0xa3])) return 'video/webm';
  return undefined;
}

/** Why an upload cannot be accepted, or undefined. */
export function mediaIssue(kind: MediaKind, declaredMime: string, body: Buffer): string | undefined {
  const lim = MEDIA_LIMITS[kind];
  if (!lim.mimes.includes(declaredMime)) return kind === 'REEL' ? 'Reels must be MP4 or WebM video' : 'Photos must be JPEG, PNG or WebP';
  if (body.length === 0) return 'The file is empty';
  if (body.length > lim.maxBytes) return `The file is larger than ${lim.maxBytes / 1024 / 1024} MB`;
  const real = sniff(body);
  if (real !== declaredMime) return 'The file does not match its type';
  return undefined;
}
