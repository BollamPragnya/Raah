/** Rules for the public handle of a tenant: it becomes a subdomain (abc -> abc.anytymfly.com), so it must be DNS-safe. */
export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

/** Subdomains that must never belong to a tenant. */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  'www', 'api', 'admin', 'app', 'mail', 'smtp', 'static', 'cdn', 'assets', 'media', 'support', 'help', 'status',
  'partner', 'partners', 'portal', 'login', 'auth', 'billing', 'anytymfly', 'staging', 'dev', 'test',
]);

export const isAvailableSlugShape = (slug: string): boolean => SLUG_PATTERN.test(slug) && !slug.includes('--') && !RESERVED_SLUGS.has(slug);

/** Best-effort handle from a business name: "ABC Travels & Tours" -> "abc-travels-tours". May still be taken or reserved. */
export function deriveSlug(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 38)
    .replace(/-+$/g, '');
  return base.length >= 3 ? base : `${base}-biz`.replace(/^-/, '');
}

const DOMAIN = /^(?=.{4,253}$)(?!-)([a-z0-9-]{1,63}(?<!-)\.)+[a-z]{2,63}$/;

/** A hostname a tenant wants for its site. Lower-case ASCII only; no scheme, port or path; no IP literals. */
export function normaliseDomain(input: string): string | undefined {
  const d = input.trim().toLowerCase().replace(/\.$/, '');
  return DOMAIN.test(d) ? d : undefined;
}

/** TA-26-XXXXXX, same alphabet as booking references. */
export function applicationRef(random: (n: number) => number, now: Date = new Date()): string {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  let tail = '';
  for (let i = 0; i < 6; i++) tail += alphabet[random(alphabet.length)];
  return `TA-${String(now.getUTCFullYear()).slice(-2)}-${tail}`;
}
