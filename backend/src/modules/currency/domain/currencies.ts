/** Currencies we know how to charge, their minor-unit digits, and which country uses which. */
export const MINOR_DIGITS: Record<string, number> = { INR: 2, USD: 2, EUR: 2, GBP: 2, AED: 2, SGD: 2, AUD: 2, CAD: 2, CHF: 2, JPY: 0 };

const EURO_COUNTRIES = ['AT', 'BE', 'HR', 'CY', 'EE', 'FI', 'FR', 'DE', 'GR', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PT', 'SK', 'SI', 'ES'];

const COUNTRY_CURRENCY: Record<string, string> = {
  IN: 'INR',
  US: 'USD',
  GB: 'GBP',
  AE: 'AED',
  ...Object.fromEntries(EURO_COUNTRIES.map((c) => [c, 'EUR'])),
};

/** The currency a country pays in, or undefined when we do not price in it. */
export const currencyForCountry = (country: string | undefined | null): string | undefined => (country ? COUNTRY_CURRENCY[country.toUpperCase()] : undefined);

export const minorDigits = (currency: string): number => MINOR_DIGITS[currency] ?? 2;

export const normaliseCountry = (v: string | undefined | null): string | undefined => {
  const c = v?.trim().toUpperCase();
  // XX and T1 are CDN placeholders for "unknown" and Tor.
  return c && /^[A-Z]{2}$/.test(c) && c !== 'XX' && c !== 'T1' ? c : undefined;
};
