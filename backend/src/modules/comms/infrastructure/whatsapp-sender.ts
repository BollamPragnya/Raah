import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AppError } from '../../../common/errors/app-error';
import { randomUUID } from 'node:crypto';

export interface WhatsAppSender {
  sendText(toE164: string, body: string): Promise<{ providerMessageId: string }>;
  /** Pre-approved template: the only kind allowed outside the 24h window. */
  sendTemplate(toE164: string, template: string, params: string[], language?: string): Promise<{ providerMessageId: string }>;
}
export const WHATSAPP_SENDER = Symbol('WHATSAPP_SENDER');

@Injectable()
export class WhatsAppCloudSender implements WhatsAppSender {
  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  async sendText(to: string, body: string) {
    return this.post(to, { type: 'text', text: { body, preview_url: false } });
  }

  async sendTemplate(to: string, template: string, params: string[], language = 'en') {
    return this.post(to, { type: 'template', template: { name: template, language: { code: language }, components: params.length ? [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }] : [] } });
  }

  private async post(to: string, message: Record<string, unknown>): Promise<{ providerMessageId: string }> {
    if (this.cfg.WHATSAPP_PROVIDER !== 'cloud' || !this.cfg.WHATSAPP_PHONE_NUMBER_ID || !this.cfg.WHATSAPP_API_TOKEN) {
      // Development: behave like a successful send so the inbox flow can be exercised.
      return { providerMessageId: `dev-${randomUUID()}` };
    }
    const res = await fetch(`https://graph.facebook.com/v20.0/${this.cfg.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.cfg.WHATSAPP_API_TOKEN}` },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: to.replace(/^\+/, ''), ...message }),
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await res.json().catch(() => ({}))) as { messages?: Array<{ id: string }>; error?: { message?: string } };
    if (!res.ok) throw new AppError('SERVICE_UNAVAILABLE', `WhatsApp: ${json.error?.message ?? res.status}`);
    return { providerMessageId: json.messages?.[0]?.id ?? `wa-${randomUUID()}` };
  }
}
