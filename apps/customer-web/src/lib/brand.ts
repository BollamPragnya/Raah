import { SITE } from "@/lib/site";

/** A white-label business's public look, as the API serves it for a hostname. Plain data. */
export interface Brand {
  slug: string;
  host: string;
  name: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  title: string;
  description: string | null;
  supportEmail: string | null;
  supportPhone: string | null;
  /** The business's address, shown in the footer. Missing on older API responses. */
  address?: string | null;
  social: Record<string, string>;
  footerText: string | null;
  /** The travel services the business's plan includes (null = all). */
  services?: string[] | null;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

const rgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = ([r, g, b]: [number, number, number]) => `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;

/** Mix `hex` towards `target` by `amount` (0 to 1). */
export const mix = (hex: string, target: string, amount: number): string => {
  const a = rgb(hex);
  const b = rgb(target);
  return toHex([a[0] + (b[0] - a[0]) * amount, a[1] + (b[1] - a[1]) * amount, a[2] + (b[2] - a[2]) * amount]);
};

/**
 * CSS variables that re-colour the storefront. Colours come from the business but are only ever emitted if they are
 * exactly #rrggbb, so nothing else can be smuggled into the page's stylesheet.
 */
export function themeCss(brand: Pick<Brand, "primaryColor" | "secondaryColor">): string {
  if (!HEX.test(brand.primaryColor) || !HEX.test(brand.secondaryColor)) return "";
  const p = brand.primaryColor;
  const a = brand.secondaryColor;
  return `:root{--primary:${p};--primary-hover:${mix(p, "#000000", 0.14)};--primary-soft:${mix(p, "#ffffff", 0.9)};--primary-ink:${mix(p, "#000000", 0.2)};--sky:${mix(p, "#ffffff", 0.18)};--ring:${p};--accent:${a};--accent-hover:${mix(a, "#000000", 0.14)};--accent-soft:${mix(a, "#ffffff", 0.92)};--accent-ink:${mix(a, "#000000", 0.22)}}`;
}

export interface SiteIdentity {
  name: string;
  phone: string | null;
  phoneHref: string | null;
  email: string | null;
  whatsappHref: string | null;
  address: string | null;
  legalLine: string;
  social: Array<{ href: string; label: string }>;
}

const SOCIAL_LABEL: Record<string, string> = { facebook: "Facebook", instagram: "Instagram", x: "X", youtube: "YouTube", linkedin: "LinkedIn" };

/** Contact details for the header, footer and help prompts: Raah's own, or the white-label business's. Never mixed. */
export function siteFor(brand: Brand | null | undefined): SiteIdentity {
  if (!brand) {
    return { name: SITE.name, phone: SITE.phone, phoneHref: SITE.phoneHref, email: SITE.email, whatsappHref: SITE.whatsappHref, address: SITE.address, legalLine: `Raah, a brand of ${SITE.legalName}`, social: [...SITE.social] };
  }
  const digits = brand.supportPhone?.replace(/\D/g, "");
  return {
    name: brand.name,
    phone: brand.supportPhone,
    phoneHref: brand.supportPhone ? `tel:${brand.supportPhone.replace(/[^+\d]/g, "")}` : null,
    email: brand.supportEmail,
    whatsappHref: brand.social.whatsapp ?? (digits ? `https://wa.me/${digits}` : null),
    address: brand.address ?? null,
    legalLine: brand.footerText ? `${brand.name}. ${brand.footerText}` : brand.name,
    social: Object.entries(brand.social).filter(([k]) => SOCIAL_LABEL[k]).map(([k, href]) => ({ href, label: SOCIAL_LABEL[k]! })),
  };
}
