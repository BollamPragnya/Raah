/**
 * Event contracts. One typed definition per event, shared by the web and app
 * SDKs through libs/contracts, so every producer sends the same shape and the
 * warehouse never receives free-form blobs.
 */
export type PropType = 'string' | 'number' | 'boolean';

export interface PropSpec {
  type: PropType;
  required?: boolean;
  maxLength?: number;
  /** Must never carry personal data (names, phone, email, passport). The validator rejects PII-looking values. */
  noPii?: true;
}

export interface EventSpec {
  name: string;
  version: number;
  props: Record<string, PropSpec>;
}

const s = (over: Partial<PropSpec> = {}): PropSpec => ({ type: 'string', maxLength: 200, ...over });
const n = (over: Partial<PropSpec> = {}): PropSpec => ({ type: 'number', ...over });

export const BUILT_IN_EVENTS: EventSpec[] = [
  { name: 'page_view', version: 1, props: { path: s({ required: true }), referrer: s(), title: s() } },
  { name: 'search', version: 1, props: { query: s({ required: true, noPii: true }), results: n(), type: s() } },
  { name: 'view_item', version: 1, props: { item_type: s({ required: true }), item_id: s({ required: true }), price_paise: n() } },
  { name: 'add_to_cart', version: 1, props: { item_type: s({ required: true }), item_id: s({ required: true }), value_paise: n(), travellers: n() } },
  { name: 'begin_checkout', version: 1, props: { value_paise: n({ required: true }), items: n() } },
  { name: 'payment_attempt', version: 1, props: { value_paise: n({ required: true }), method: s() } },
  { name: 'purchase', version: 1, props: { booking_ref: s({ required: true }), value_paise: n({ required: true }), currency: s(), items: n() } },
  { name: 'lead_submit', version: 1, props: { source: s({ required: true }), destination: s() } },
  { name: 'experiment_exposure', version: 1, props: { experiment: s({ required: true }), variant: s({ required: true }) } },
];

export type Violation = { prop: string; problem: string };

const PROP_NAME = /^[a-z][a-z0-9_]{0,50}$/;
const PROP_TYPES: readonly PropType[] = ['string', 'number', 'boolean'];
export const MAX_PROPS = 30;

/** Problems with an admin-written property list (empty when it is a usable schema). */
export function checkPropSpecs(props: unknown): string[] {
  if (!props || typeof props !== 'object' || Array.isArray(props)) return ['properties must be an object of name -> definition'];
  const entries = Object.entries(props as Record<string, unknown>);
  const out: string[] = [];
  if (entries.length > MAX_PROPS) out.push(`at most ${MAX_PROPS} properties`);
  for (const [name, raw] of entries) {
    const def = raw as Partial<PropSpec> | null;
    if (!PROP_NAME.test(name)) out.push(`${name}: use lower-case letters, digits and underscores, starting with a letter`);
    if (!def || typeof def !== 'object' || !PROP_TYPES.includes(def.type as PropType)) out.push(`${name}: type must be string, number or boolean`);
    else {
      if (def.maxLength !== undefined && (!Number.isInteger(def.maxLength) || def.maxLength < 1 || def.maxLength > 1000)) out.push(`${name}: maxLength must be 1-1000`);
      if (def.maxLength !== undefined && def.type !== 'string') out.push(`${name}: maxLength only applies to strings`);
    }
  }
  return out;
}

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE = /(?:\+?\d[\s-]?){10,}/;

/** Validates props against a spec. Unknown props are rejected (the schema is the contract). */
export function validateProps(spec: EventSpec, props: Record<string, unknown>): Violation[] {
  const out: Violation[] = [];
  for (const [name, def] of Object.entries(spec.props)) {
    const v = props[name];
    if (v === undefined || v === null) {
      if (def.required) out.push({ prop: name, problem: 'required' });
      continue;
    }
    if (typeof v !== def.type) {
      out.push({ prop: name, problem: `expected ${def.type}` });
      continue;
    }
    if (typeof v === 'string') {
      if (def.maxLength && v.length > def.maxLength) out.push({ prop: name, problem: `longer than ${def.maxLength}` });
      if (EMAIL.test(v) || PHONE.test(v)) out.push({ prop: name, problem: 'looks like personal data (email/phone)' });
    }
    if (typeof v === 'number' && !Number.isFinite(v)) out.push({ prop: name, problem: 'not a finite number' });
  }
  for (const name of Object.keys(props)) if (!(name in spec.props)) out.push({ prop: name, problem: 'not in the event schema' });
  return out;
}

export interface EventEnvelope {
  eventId: string;
  name: string;
  version: number;
  ts: string; // client time, clamped
  receivedAt: string;
  anonId: string;
  sessionId?: string;
  userId?: string;
  props: Record<string, unknown>;
  ctx: { ipHash?: string; ua?: string; country?: string };
}

/** Client clocks lie; never trust a timestamp further than a day from now. */
export function clampTimestamp(ts: string | undefined, now: Date): string {
  const t = ts ? new Date(ts).getTime() : NaN;
  if (!Number.isFinite(t) || Math.abs(t - now.getTime()) > 86_400_000) return now.toISOString();
  return new Date(t).toISOString();
}
