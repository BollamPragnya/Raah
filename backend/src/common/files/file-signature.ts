/**
 * What a file really is, read from its first bytes ("magic numbers"), so a renamed .exe or an HTML page sent as
 * image/jpeg is caught no matter what the browser said. Pure: give it the start of the file (64 bytes is plenty).
 */
export type SniffedType =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/avif'
  | 'image/gif'
  | 'application/pdf'
  | 'video/mp4'
  | 'video/quicktime'
  | 'video/webm';

const startsWith = (b: Buffer, bytes: number[], offset = 0): boolean => bytes.every((v, i) => b[offset + i] === v);
const ascii = (b: Buffer, from: number, to: number): string => b.subarray(from, to).toString('latin1');

export function sniffType(head: Buffer): SniffedType | undefined {
  if (head.length < 4) return undefined;
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (ascii(head, 0, 6) === 'GIF87a' || ascii(head, 0, 6) === 'GIF89a') return 'image/gif';
  if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP') return 'image/webp';
  if (ascii(head, 0, 5) === '%PDF-') return 'application/pdf';
  if (startsWith(head, [0x1a, 0x45, 0xdf, 0xa3])) return 'video/webm'; // EBML (WebM / Matroska)
  // ISO base media: [size][ftyp][brand]. The brand tells AVIF, QuickTime and MP4 apart.
  if (head.length >= 12 && ascii(head, 4, 8) === 'ftyp') {
    const brand = ascii(head, 8, 12);
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (brand === 'qt  ') return 'video/quicktime';
    return 'video/mp4';
  }
  return undefined;
}

/**
 * Whether the bytes are acceptable for the content type the uploader declared. MP4 and QuickTime share a container,
 * so either is accepted for the other.
 */
export function matchesDeclared(declared: string, sniffed: SniffedType | undefined): boolean {
  if (!sniffed) return false;
  if (declared === sniffed) return true;
  const video = new Set(['video/mp4', 'video/quicktime']);
  return video.has(declared) && video.has(sniffed);
}
