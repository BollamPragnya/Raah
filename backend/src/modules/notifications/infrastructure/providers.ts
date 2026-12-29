import { BaileysClient } from './baileys-client';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { JWT } from 'google-auth-library';
import { createTransport, type Transporter } from 'nodemailer';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { NotificationChannel } from '../../../common/queue/jobs';

export interface DeliveryRequest {
  channel: NotificationChannel;
  to: string; // email address, E.164 phone, or device token
  subject?: string;
  text: string;
  html?: string;
  /** SMS: DLT-registered template id. WhatsApp: approved template name. */
  providerTemplateId?: string;
  /** WhatsApp template parameters, in placeholder order. */
  templateParams?: string[];
  /** WhatsApp authentication templates: the one-time code also goes to the template's copy-code button. */
  authCode?: string;
  locale: string;
  logId: string;
  /** Documents sent with the message: email attaches the bytes, WhatsApp sends the first one as a document by link. */
  attachments?: DeliveryAttachment[];
}

export interface DeliveryAttachment {
  filename: string;
  mime: string;
  /** File contents (email). */
  content?: Buffer;
  /** Short-lived link to the file (WhatsApp downloads it from here). */
  url?: string;
}

export interface DeliveryResult {
  providerMessageId: string;
  receipt?: Record<string, unknown>;
}

/** A transient failure the queue should retry vs a permanent one it should not. */
export class DeliveryError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    /** The address or device token will never work again (a push token FCM says is gone). */
    readonly deadRecipient = false,
  ) {
    super(message);
  }
}

export interface ChannelProvider {
  readonly channel: NotificationChannel;
  send(req: DeliveryRequest): Promise<DeliveryResult>;
}

export const CHANNEL_PROVIDERS = Symbol('CHANNEL_PROVIDERS');

/** Development/default provider: logs instead of sending. */
export class LogProvider implements ChannelProvider {
  private readonly logger = new Logger('NotificationLog');
  constructor(readonly channel: NotificationChannel) {}
  async send(req: DeliveryRequest): Promise<DeliveryResult> {
    const files = req.attachments?.length ? ` attachments=${req.attachments.map((a) => a.filename).join(',')}` : '';
    this.logger.log(`[${req.channel}] to=${mask(req.to)} ${req.subject ? `subject="${req.subject}" ` : ''}body="${req.text.slice(0, 120)}"${files}`);
    return { providerMessageId: `log-${randomUUID()}` };
  }
}
const mask = (s: string): string => (s.length <= 4 ? '****' : `${s.slice(0, 2)}***${s.slice(-2)}`);

/**
 * SES errors that retrying cannot fix: the message or sender is refused, or the sender configuration is wrong.
 * Throttling, sending-paused and network errors are left retryable so the queue backs off and tries again.
 */
export const isPermanentSesError = (name: string): boolean =>
  /MessageRejected|BadRequest|InvalidParameter|AccountSuspended|MailFromDomainNotVerified|NotFound|ConfigurationSetDoesNotExist/i.test(name);

/** Amazon SES v2. Delivery/bounce receipts arrive later via SNS (see SnsReceiptController). */
export class SesEmailProvider implements ChannelProvider {
  readonly channel = 'EMAIL' as const;
  private readonly client: SESv2Client;
  constructor(
    region: string,
    private readonly from: string,
    private readonly configurationSet?: string,
  ) {
    this.client = new SESv2Client({ region });
  }
  async send(req: DeliveryRequest): Promise<DeliveryResult> {
    try {
      const res = await this.client.send(
        new SendEmailCommand({
          FromEmailAddress: this.from,
          Destination: { ToAddresses: [req.to] },
          ConfigurationSetName: this.configurationSet,
          EmailTags: [{ Name: 'logId', Value: req.logId }],
          // Simple content cannot carry files: with attachments the message is sent as raw MIME.
          Content: req.attachments?.some((a) => a.content)
            ? { Raw: { Data: mimeMessage({ from: this.from, to: req.to, subject: req.subject ?? 'AnytymFly', text: req.text, html: req.html, attachments: req.attachments.filter((a) => a.content) }) } }
            : {
                Simple: {
                  Subject: { Data: req.subject ?? 'AnytymFly', Charset: 'UTF-8' },
                  Body: { Text: { Data: req.text, Charset: 'UTF-8' }, ...(req.html ? { Html: { Data: req.html, Charset: 'UTF-8' } } : {}) },
                },
              },
        }),
      );
      return { providerMessageId: res.MessageId ?? `ses-${randomUUID()}` };
    } catch (err) {
      throw new DeliveryError(`SES: ${(err as Error).message}`, !isPermanentSesError((err as { name?: string }).name ?? ''));
    }
  }
}

/**
 * Plain SMTP (Gmail with an app password, or any relay). Authentication and 5xx replies are permanent; timeouts,
 * connection resets and 4xx replies are retried by the queue.
 */
export class SmtpEmailProvider implements ChannelProvider {
  readonly channel = 'EMAIL' as const;
  private readonly transport: Transporter;
  constructor(
    host: string,
    port: number,
    user: string,
    // Google shows app passwords in groups ("abcd efgh ijkl mnop"); the spaces are not part of the password.
    password: string,
    private readonly from: string,
  ) {
    this.transport = createTransport({ host, port, secure: port === 465, auth: { user, pass: password.replace(/\s+/g, '') }, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000 });
  }
  async send(req: DeliveryRequest): Promise<DeliveryResult> {
    try {
      const info = await this.transport.sendMail({
        from: this.from,
        to: req.to,
        subject: req.subject ?? 'AnytymFly',
        text: req.text,
        html: req.html,
        attachments: req.attachments?.filter((a) => a.content).map((a) => ({ filename: a.filename, contentType: a.mime, content: a.content })),
        headers: { 'X-Notification-Log': req.logId },
      });
      return { providerMessageId: info.messageId ?? `smtp-${randomUUID()}` };
    } catch (err) {
      const e = err as { code?: string; responseCode?: number; message: string };
      const permanent = e.code === 'EAUTH' || e.code === 'EENVELOPE' || (e.responseCode !== undefined && e.responseCode >= 500);
      throw new DeliveryError(`SMTP: ${e.message}`, !permanent);
    }
  }
}

/** A multipart/mixed message: text and HTML alternatives, then each file base64-encoded (RFC 2045/2046). */
export function mimeMessage(m: { from: string; to: string; subject: string; text: string; html?: string; attachments: DeliveryAttachment[] }): Uint8Array {
  const mixed = `mixed_${randomUUID()}`;
  const alt = `alt_${randomUUID()}`;
  const b64 = (b: Buffer) => b.toString('base64').replace(/.{76}/g, '$&\r\n');
  const header = (v: string) => (/^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v).toString('base64')}?=`);
  const lines = [
    `From: ${m.from}`,
    `To: ${m.to}`,
    `Subject: ${header(m.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
    '',
    `--${mixed}`,
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    '',
    `--${alt}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64(Buffer.from(m.text)),
    ...(m.html ? [`--${alt}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(Buffer.from(m.html))] : []),
    `--${alt}--`,
    ...m.attachments.flatMap((a) => [`--${mixed}`, `Content-Type: ${a.mime}; name="${a.filename}"`, `Content-Disposition: attachment; filename="${a.filename}"`, 'Content-Transfer-Encoding: base64', '', b64(a.content!)]),
    `--${mixed}--`,
    '',
  ];
  return Buffer.from(lines.join('\r\n'));
}

/** Generic JSON-over-HTTP SMS gateway with DLT template id (every Indian SMS vendor fits this shape). */
export class HttpSmsProvider implements ChannelProvider {
  readonly channel = 'SMS' as const;
  constructor(
    private readonly url: string,
    private readonly apiKey: string,
    private readonly senderId: string,
  ) {}
  async send(req: DeliveryRequest): Promise<DeliveryResult> {
    if (!req.providerTemplateId) throw new DeliveryError('SMS requires a DLT-approved template id', false);
    let res: Response;
    try {
      res = await fetch(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({ to: req.to.replace(/^\+/, ''), sender: this.senderId, message: req.text, dltTemplateId: req.providerTemplateId, reference: req.logId }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      throw new DeliveryError(`SMS gateway unreachable: ${(err as Error).message}`, true);
    }
    const body = (await res.json().catch(() => ({}))) as { id?: string; messageId?: string };
    if (!res.ok) throw new DeliveryError(`SMS gateway ${res.status}`, res.status >= 500 || res.status === 429);
    return { providerMessageId: String(body.messageId ?? body.id ?? `sms-${randomUUID()}`), receipt: body as Record<string, unknown> };
  }
}

/** Firebase Cloud Messaging HTTP v1 (the legacy server-key API has been shut down). */
export interface FcmFailure {
  retryable: boolean;
  /** The device token is no longer valid and should be forgotten. */
  deadToken: boolean;
}

/**
 * FCM HTTP v1 error handling. Retry what can pass on its own (server errors, quota, an expired access token);
 * stop on what cannot (a dead token, a wrong sender, a malformed message).
 */
export function classifyFcmFailure(httpStatus: number, status?: string): FcmFailure {
  const deadToken = status === 'UNREGISTERED' || (httpStatus === 404 && status !== 'NOT_FOUND_PROJECT');
  if (deadToken) return { retryable: false, deadToken: true };
  if (status === 'INVALID_ARGUMENT' || status === 'SENDER_ID_MISMATCH' || httpStatus === 400 || httpStatus === 403) return { retryable: false, deadToken: status === 'INVALID_ARGUMENT' };
  return { retryable: httpStatus >= 500 || httpStatus === 429 || httpStatus === 401, deadToken: false };
}

export class FcmProvider implements ChannelProvider {
  readonly channel = 'PUSH' as const;
  private readonly auth: JWT;
  constructor(
    serviceAccountJson: string,
    private readonly projectId: string,
    /** FCM checks the message and the token but delivers nothing. For sandbox runs. */
    private readonly validateOnly = false,
  ) {
    const sa = JSON.parse(serviceAccountJson) as { client_email: string; private_key: string };
    this.auth = new JWT({ email: sa.client_email, key: sa.private_key, scopes: ['https://www.googleapis.com/auth/firebase.messaging'] });
  }
  async send(req: DeliveryRequest): Promise<DeliveryResult> {
    // A failure to get an access token (network, bad key) is ours to fix, not the device's: keep retrying.
    const { token } = await this.auth.getAccessToken().catch((err) => {
      throw new DeliveryError(`FCM auth failed: ${(err as Error).message}`, true);
    });
    if (!token) throw new DeliveryError('FCM auth returned no access token', true);
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${this.projectId}/messages:send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...(this.validateOnly ? { validate_only: true } : {}), message: { token: req.to, notification: { title: req.subject ?? 'AnytymFly', body: req.text }, data: { logId: req.logId } } }),
      signal: AbortSignal.timeout(10_000),
    }).catch((err) => {
      throw new DeliveryError(`FCM unreachable: ${(err as Error).message}`, true);
    });
    const body = (await res.json().catch(() => ({}))) as { name?: string; error?: { status?: string; message?: string } };
    if (!res.ok) {
      const f = classifyFcmFailure(res.status, body.error?.status);
      throw new DeliveryError(`FCM ${res.status} ${body.error?.status ?? ''}`, f.retryable, f.deadToken);
    }
    return { providerMessageId: body.name ?? `fcm-${randomUUID()}`, receipt: body as Record<string, unknown> };
  }
}

/**
 * WhatsApp refuses template parameters with new lines, tabs, four or more spaces in a row, or nothing at all
 * (error 132018 / 132000). Customer-supplied text such as names can contain any of these.
 */
export function cleanTemplateParam(value: string): string {
  const t = value.replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim();
  return t === '' ? '-' : t.slice(0, 1024);
}

/**
 * WhatsApp Cloud API error codes that are about load, not about the message: retry them even when Meta answers with a
 * 4xx. Everything else in the 4xx range (bad template, number not on WhatsApp, expired token) is permanent.
 */
const WHATSAPP_RETRYABLE_CODES = new Set([1, 2, 4, 17, 80007, 130429, 131000, 131016, 131048, 131056]);
export const isRetryableWhatsApp = (httpStatus: number, code?: number): boolean => httpStatus >= 500 || httpStatus === 429 || (code !== undefined && WHATSAPP_RETRYABLE_CODES.has(code));

/** WhatsApp Cloud API (template messages: the only kind allowed outside the 24h window). */
export class WhatsAppCloudProvider implements ChannelProvider {
  readonly channel = 'WHATSAPP' as const;
  constructor(
    private readonly phoneNumberId: string,
    private readonly token: string,
    /** Meta retires each Graph API version after about two years, so it is configuration, not code. */
    private readonly graphVersion = 'v23.0',
  ) {}
  async send(req: DeliveryRequest): Promise<DeliveryResult> {
    if (!req.providerTemplateId) throw new DeliveryError('WhatsApp requires an approved template name', false);
    const res = await fetch(`https://graph.facebook.com/${this.graphVersion}/${this.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token}` },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: req.to.replace(/^\+/, ''),
        type: 'template',
        template: {
          name: req.providerTemplateId,
          language: { code: req.locale === 'hi' ? 'hi' : 'en' },
          // A template with a DOCUMENT header carries the first attachment (e.g. the confirmation PDF) by link.
          components: [
            ...(req.attachments?.[0]?.url ? [{ type: 'header', parameters: [{ type: 'document', document: { link: req.attachments[0].url, filename: req.attachments[0].filename } }] }] : []),
            ...(req.templateParams?.length ? [{ type: 'body', parameters: req.templateParams.map((text) => ({ type: 'text', text: cleanTemplateParam(text) })) }] : []),
            ...(req.authCode ? [{ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: req.authCode }] }] : []),
          ],
        },
      }),
      signal: AbortSignal.timeout(10_000),
    }).catch((err) => {
      throw new DeliveryError(`WhatsApp unreachable: ${(err as Error).message}`, true);
    });
    const body = (await res.json().catch(() => ({}))) as { messages?: Array<{ id: string }>; error?: { message?: string; code?: number } };
    if (!res.ok) throw new DeliveryError(`WhatsApp ${res.status} (code ${body.error?.code ?? '?'}): ${body.error?.message ?? ''}`, isRetryableWhatsApp(res.status, body.error?.code));
    return { providerMessageId: body.messages?.[0]?.id ?? `wa-${randomUUID()}` };
  }
}

/** Temporary WhatsApp sender (see BaileysClient). Sends the rendered text; no approved template needed. */
export class WhatsAppBaileysProvider implements ChannelProvider {
  readonly channel = 'WHATSAPP' as const;
  /** Only the worker process (the one that sends) opens the connection: two processes on one session would fight over it. */
  constructor(private readonly client: BaileysClient, connect: boolean) {
    if (connect) client.start();
  }
  async send(req: DeliveryRequest): Promise<DeliveryResult> {
    if (this.client.state === 'needs-qr') throw new DeliveryError('WhatsApp (Baileys) is not linked: scan the QR printed in the server log', false);
    if (this.client.state !== 'open') throw new DeliveryError('WhatsApp (Baileys) is reconnecting', true);
    if ((await this.client.hasWhatsApp(req.to)) === false) throw new DeliveryError('That number is not on WhatsApp', false);
    try {
      return { providerMessageId: await this.client.sendText(req.to, req.text) };
    } catch (err) {
      throw new DeliveryError(`WhatsApp (Baileys): ${(err as Error).message}`, true);
    }
  }
}

export function channelProvidersFactory(cfg: AppConfig): ChannelProvider[] {
  const email: ChannelProvider =
    cfg.EMAIL_PROVIDER === 'ses'
      ? new SesEmailProvider(cfg.AWS_REGION, cfg.EMAIL_FROM, cfg.SES_CONFIGURATION_SET)
      : cfg.EMAIL_PROVIDER === 'smtp' && cfg.SMTP_USER && cfg.SMTP_PASSWORD
        ? new SmtpEmailProvider(cfg.SMTP_HOST, cfg.SMTP_PORT, cfg.SMTP_USER, cfg.SMTP_PASSWORD, cfg.EMAIL_FROM)
        : new LogProvider('EMAIL');
  const sms: ChannelProvider = cfg.SMS_PROVIDER === 'http' && cfg.SMS_HTTP_URL && cfg.SMS_API_KEY ? new HttpSmsProvider(cfg.SMS_HTTP_URL, cfg.SMS_API_KEY, cfg.SMS_SENDER_ID) : new LogProvider('SMS');
  const push: ChannelProvider =
    cfg.PUSH_PROVIDER === 'fcm' && cfg.FCM_SERVICE_ACCOUNT_JSON && cfg.FCM_PROJECT_ID ? new FcmProvider(cfg.FCM_SERVICE_ACCOUNT_JSON, cfg.FCM_PROJECT_ID, cfg.FCM_VALIDATE_ONLY) : new LogProvider('PUSH');
  const whatsapp: ChannelProvider =
    cfg.WHATSAPP_PROVIDER === 'baileys'
      ? new WhatsAppBaileysProvider(new BaileysClient(cfg.WHATSAPP_AUTH_DIR), cfg.ENABLE_WORKERS)
      : cfg.WHATSAPP_PROVIDER === 'cloud' && cfg.WHATSAPP_PHONE_NUMBER_ID && cfg.WHATSAPP_API_TOKEN ? new WhatsAppCloudProvider(cfg.WHATSAPP_PHONE_NUMBER_ID, cfg.WHATSAPP_API_TOKEN, cfg.WHATSAPP_GRAPH_VERSION) : new LogProvider('WHATSAPP');
  return [email, sms, push, whatsapp];
}

export const channelProviders = { provide: CHANNEL_PROVIDERS, inject: [APP_CONFIG], useFactory: channelProvidersFactory };

@Injectable()
export class ProviderRegistry {
  constructor(@Inject(CHANNEL_PROVIDERS) private readonly providers: ChannelProvider[]) {}
  for(channel: NotificationChannel): ChannelProvider {
    const p = this.providers.find((x) => x.channel === channel);
    if (!p) throw new Error(`No provider for ${channel}`);
    return p;
  }

  /** False while a channel only logs (no SES / WhatsApp account configured yet). */
  isConfigured(channel: NotificationChannel): boolean {
    return !(this.for(channel) instanceof LogProvider);
  }
}
