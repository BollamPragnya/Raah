/**
 * Tiny, safe template engine: `{{name}}`, `{{user.name}}` and filters
 * `{{amount | inr}}`, `{{date | date}}`. No code execution, strict about
 * missing variables (a broken template fails loudly in preview, not silently
 * in a customer's inbox).
 */
export class TemplateRenderError extends Error {
  constructor(
    message: string,
    readonly missing: string[] = [],
  ) {
    super(message);
  }
}

const TOKEN = /\{\{\s*([\w.]+)\s*(?:\|\s*(\w+)\s*)?\}\}/g;

export function extractVariables(body: string): string[] {
  const out = new Set<string>();
  for (const m of body.matchAll(TOKEN)) out.add(m[1]!);
  return [...out];
}

import { escapeHtml, formatInr } from '../../../common/format/text';

export { escapeHtml, formatInr };

const FILTERS: Record<string, (v: unknown) => string> = {
  inr: (v) => formatInr(Number(v)),
  date: (v) => {
    const d = new Date(String(v));
    return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  },
  upper: (v) => String(v).toUpperCase(),
};


function lookup(data: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), data);
}

export function render(body: string, data: Record<string, unknown>, opts: { html?: boolean } = {}): string {
  const missing: string[] = [];
  const out = body.replace(TOKEN, (_all, name: string, filter?: string) => {
    const value = lookup(data, name);
    if (value === undefined || value === null) {
      missing.push(name);
      return '';
    }
    let text: string;
    if (filter) {
      const f = FILTERS[filter];
      if (!f) throw new TemplateRenderError(`Unknown filter "${filter}"`);
      text = f(value);
    } else {
      text = String(value);
    }
    return opts.html ? escapeHtml(text) : text;
  });
  if (missing.length) throw new TemplateRenderError(`Missing template variables: ${[...new Set(missing)].join(', ')}`, [...new Set(missing)]);
  return out;
}

/**
 * WhatsApp template parameters: one per variable, in extractVariables order, formatted exactly as in the text (a
 * `{{expires | date}}` goes out as "5 Nov 2026", not the raw timestamp). A missing value is sent empty.
 */
export function templateParams(body: string, data: Record<string, unknown>): string[] {
  const seen = new Map<string, string | undefined>();
  for (const m of body.matchAll(TOKEN)) if (!seen.has(m[1]!)) seen.set(m[1]!, m[2]);
  return [...seen].map(([name, filter]) => {
    const value = lookup(data, name);
    if (value === undefined || value === null) return '';
    const f = filter ? FILTERS[filter] : undefined;
    return f ? f(value) : String(value);
  });
}
