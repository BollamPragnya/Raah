/** Pure rules for business branding (colours, logo and social links). Shared by every module that prints or serves a brand. */

export const HEX = /^#[0-9a-fA-F]{6}$/;

const channel = (c: number): number => {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** WCAG contrast ratio between two #rrggbb colours (1 to 21). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Buttons carry white text on the primary colour: it must stay readable (WCAG large-text minimum, 3:1). */
export const primaryReadable = (hex: string): boolean => contrast(hex, '#ffffff') >= 3;

/** An https URL with no credentials, or undefined. Used for logos and social links, which are rendered or linked as-is. */
export function httpsUrl(input: string | undefined | null, maxLength = 500): string | undefined {
  const v = input?.trim();
  if (!v || v.length > maxLength) return undefined;
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.')) return undefined;
    return u.toString();
  } catch {
    return undefined;
  }
}

export const SOCIAL_KEYS = ['facebook', 'instagram', 'x', 'youtube', 'linkedin', 'whatsapp'] as const;
