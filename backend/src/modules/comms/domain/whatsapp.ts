import { createHmac, timingSafeEqual } from 'node:crypto';

export interface InboundMessage {
  externalId: string;
  from: string; // E.164 with +
  name?: string;
  at: Date;
  type: string;
  text: string;
  mediaId?: string;
}

export interface StatusUpdate {
  externalId: string;
  status: 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
  recipient?: string;
  at: Date;
}

export interface ParsedWebhook {
  messages: InboundMessage[];
  statuses: StatusUpdate[];
}

interface WaPayload {
  entry?: Array<{
    changes?: Array<{
      value?: {
        contacts?: Array<{ wa_id: string; profile?: { name?: string } }>;
        messages?: Array<{ id: string; from: string; timestamp: string; type: string; text?: { body: string }; image?: { id: string; caption?: string }; document?: { id: string; filename?: string }; audio?: { id: string }; button?: { text: string }; interactive?: { button_reply?: { title: string }; list_reply?: { title: string } } }>;
        statuses?: Array<{ id: string; status: string; timestamp: string; recipient_id?: string }>;
      };
    }>;
  }>;
}

/** WhatsApp sends `X-Hub-Signature-256: sha256=<hmac of the raw body>`. */
export function verifyHubSignature(appSecret: string, rawBody: Buffer, header: string | undefined): boolean {
  if (!header?.startsWith('sha256=')) return false;
  const expected = Buffer.from(createHmac('sha256', appSecret).update(rawBody).digest('hex'));
  const actual = Buffer.from(header.slice(7));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const STATUS: Record<string, StatusUpdate['status']> = { sent: 'SENT', delivered: 'DELIVERED', read: 'READ', failed: 'FAILED' };

/** Flattens the nested WhatsApp Cloud webhook into messages and delivery statuses. */
export function parseWebhook(body: unknown): ParsedWebhook {
  const out: ParsedWebhook = { messages: [], statuses: [] };
  for (const entry of (body as WaPayload)?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const v = change.value;
      if (!v) continue;
      const names = new Map((v.contacts ?? []).map((c) => [c.wa_id, c.profile?.name]));
      for (const m of v.messages ?? []) {
        const text = m.text?.body ?? m.image?.caption ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? (m.document?.filename ? `[document] ${m.document.filename}` : `[${m.type}]`);
        out.messages.push({
          externalId: m.id,
          from: `+${m.from}`,
          name: names.get(m.from),
          at: new Date(Number(m.timestamp) * 1000),
          type: m.type,
          text,
          mediaId: m.image?.id ?? m.document?.id ?? m.audio?.id,
        });
      }
      for (const s of v.statuses ?? []) {
        const status = STATUS[s.status];
        if (status) out.statuses.push({ externalId: s.id, status, recipient: s.recipient_id ? `+${s.recipient_id}` : undefined, at: new Date(Number(s.timestamp) * 1000) });
      }
    }
  }
  return out;
}

/**
 * WhatsApp only allows free-form replies within 24 hours of the customer's
 * last message; after that only pre-approved templates may be sent.
 */
export const SERVICE_WINDOW_MS = 24 * 3_600_000;
export const withinServiceWindow = (lastInboundAt: Date | null | undefined, now: Date): boolean => !!lastInboundAt && now.getTime() - lastInboundAt.getTime() < SERVICE_WINDOW_MS;

/** Exotel call outcome -> our status. Unanswered inbound calls become missed-call leads. */
export function callStatus(raw: string): 'ANSWERED' | 'MISSED' | 'BUSY' {
  const s = raw.toLowerCase();
  if (s === 'completed' || s === 'answered' || s === 'in-progress') return 'ANSWERED';
  if (s === 'busy') return 'BUSY';
  return 'MISSED'; // no-answer, failed, canceled ...
}
