import { currencyForCountry, normaliseCountry } from './currencies';

export type CurrencySource = 'selected' | 'account' | 'ip' | 'language' | 'default';

export interface DetectInput {
  /** Currency the visitor picked in the switcher (cookie / header). Highest priority. */
  selected?: string;
  /** Saved on the account of a signed-in user. */
  accountCurrency?: string | null;
  accountCountry?: string | null;
  /** Country from the CDN/proxy geo-IP header. */
  ipCountry?: string;
  acceptLanguage?: string;
  supported: string[];
  base: string;
}

export interface DetectResult {
  currency: string;
  country?: string;
  source: CurrencySource;
}

/** Region of the first language tag that has one: "en-GB,en;q=0.9" gives "GB". */
export function languageCountry(header: string | undefined): string | undefined {
  for (const part of (header ?? '').split(',')) {
    const tag = part.split(';')[0]!.trim();
    const c = normaliseCountry(tag.split('-')[1]);
    if (c) return c;
  }
  return undefined;
}

/**
 * Which currency to show and charge. A deliberate choice beats the account, the account beats geo-IP (so a registered
 * user keeps their currency while travelling), and geo-IP beats the browser language. Unsupported currencies fall through.
 */
export function detectCurrency(i: DetectInput): DetectResult {
  const ok = (c: string | null | undefined): c is string => !!c && i.supported.includes(c);
  const sel = i.selected?.toUpperCase();
  if (ok(sel)) return { currency: sel, country: normaliseCountry(i.accountCountry) ?? normaliseCountry(i.ipCountry), source: 'selected' };

  const acct = i.accountCurrency ?? currencyForCountry(i.accountCountry);
  if (ok(acct)) return { currency: acct, country: normaliseCountry(i.accountCountry), source: 'account' };

  const ip = normaliseCountry(i.ipCountry);
  const byIp = currencyForCountry(ip);
  if (ok(byIp)) return { currency: byIp, country: ip, source: 'ip' };

  const lang = languageCountry(i.acceptLanguage);
  const byLang = currencyForCountry(lang);
  if (ok(byLang)) return { currency: byLang, country: lang, source: 'language' };

  return { currency: i.base, country: ip ?? lang, source: 'default' };
}
