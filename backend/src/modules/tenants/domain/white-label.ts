/** Pure rules for white-label branding and domains. */

export { HEX, contrast, httpsUrl, luminance, primaryReadable, SOCIAL_KEYS } from '../../../common/tenant/brand-rules';

export const CHALLENGE_PREFIX = '_anytymfly-challenge';
export const challengeName = (hostname: string): string => `${CHALLENGE_PREFIX}.${hostname}`;

/** The hostname a request was made for: lower-case, no port, no trailing dot. */
export function hostOf(raw: string | undefined | null): string | undefined {
  const v = raw?.split(',')[0]?.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  return v && /^[a-z0-9.-]{3,253}$/.test(v) ? v : undefined;
}

/** True when `host` is `base` itself or any name beneath it. */
export const isUnder = (host: string, base: string): boolean => host === base || host.endsWith(`.${base}`);

/** www.example.com and example.com are the same site to a visitor; compare on this. */
export const stripWww = (host: string): string => host.replace(/^www\./, '');
