import { createHash } from 'node:crypto';

/** Ad platforms want identifiers lowercased/normalised and SHA-256 hashed. Raw PII never leaves our systems. */
export const sha256Hex = (v: string): string => createHash('sha256').update(v).digest('hex');

export const hashEmail = (email: string): string => sha256Hex(email.trim().toLowerCase());

/** E.164 digits without '+': 919876543210. */
export const hashPhone = (phone: string): string => sha256Hex(phone.replace(/\D/g, ''));

export interface PurchaseConversion {
  /** Same id as the browser pixel's event so the platform de-duplicates browser + server. */
  eventId: string;
  eventTime: number; // unix seconds
  valuePaise: number;
  currency: string;
  email?: string | null;
  phone?: string | null;
  fbc?: string;
  fbp?: string;
  gclid?: string;
  sourceUrl?: string;
}

/** Meta Conversions API body for one Purchase. */
export function metaPurchasePayload(c: PurchaseConversion, testEventCode?: string): Record<string, unknown> {
  const userData: Record<string, unknown> = {};
  if (c.email) userData.em = [hashEmail(c.email)];
  if (c.phone) userData.ph = [hashPhone(c.phone)];
  if (c.fbc) userData.fbc = c.fbc;
  if (c.fbp) userData.fbp = c.fbp;
  return {
    data: [
      {
        event_name: 'Purchase',
        event_time: c.eventTime,
        event_id: c.eventId,
        action_source: 'website',
        event_source_url: c.sourceUrl,
        user_data: userData,
        custom_data: { currency: c.currency, value: Math.round(c.valuePaise) / 100 },
      },
    ],
    ...(testEventCode ? { test_event_code: testEventCode } : {}),
  };
}

/** Google Ads offline click conversion (needs the gclid captured at click time). */
export function googleConversionPayload(c: PurchaseConversion, conversionAction: string): Record<string, unknown> | undefined {
  if (!c.gclid) return undefined;
  const t = new Date(c.eventTime * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())} ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}+00:00`;
  return {
    conversions: [{ gclid: c.gclid, conversionAction, conversionDateTime: stamp, conversionValue: Math.round(c.valuePaise) / 100, currencyCode: c.currency, orderId: c.eventId }],
    partialFailure: true,
  };
}
