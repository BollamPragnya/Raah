import { Logger } from '@nestjs/common';
import type { WASocket } from '@whiskeysockets/baileys';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import QRCode from 'qrcode';

// Baileys is an ES module and this backend is CommonJS: load it with a real dynamic import (TypeScript would
// otherwise turn `import()` into `require()`), and only when the provider is actually used.
const loadBaileys = (): Promise<typeof import('@whiskeysockets/baileys')> => new Function('m', 'return import(m)')('@whiskeysockets/baileys');

export type BaileysState = 'connecting' | 'needs-qr' | 'open';

/** What the worker publishes for the admin portal (the API is a separate process, so it reads this file). */
interface StatusFile {
  state: BaileysState;
  qr?: string;
  /** The linked WhatsApp number, digits only. */
  me?: string;
  updatedAt: number;
}
const statusPath = (authDir: string): string => `${authDir.replace(/[\\/]+$/, '')}.status.json`;
const STALE_MS = 75_000;

export interface WhatsAppStatus {
  provider: 'baileys';
  /** `offline`: the worker has not reported recently (not running, or no Redis). */
  state: BaileysState | 'offline';
  /** PNG data URL of the QR to scan, only while `needs-qr`. */
  qrDataUrl?: string;
  me?: string;
  updatedAt?: string;
}

/** Read by the API process. */
export async function readBaileysStatus(authDir: string): Promise<WhatsAppStatus> {
  let f: StatusFile | undefined;
  try {
    f = JSON.parse(readFileSync(statusPath(authDir), 'utf8')) as StatusFile;
  } catch {
    /* never started */
  }
  if (!f || Date.now() - f.updatedAt > STALE_MS) return { provider: 'baileys', state: 'offline', updatedAt: f ? new Date(f.updatedAt).toISOString() : undefined };
  return {
    provider: 'baileys',
    state: f.state,
    me: f.me,
    updatedAt: new Date(f.updatedAt).toISOString(),
    ...(f.state === 'needs-qr' && f.qr ? { qrDataUrl: await QRCode.toDataURL(f.qr, { margin: 1, width: 280 }) } : {}),
  };
}

/**
 * TEMPORARY stand-in for the official WhatsApp Cloud API. Baileys drives a normal WhatsApp account through the
 * WhatsApp Web protocol: unofficial, the number can be banned, and the session needs a one-time QR scan.
 * Swap WHATSAPP_PROVIDER to `cloud` once Meta is set up; nothing else changes.
 */
export class BaileysClient {
  private readonly logger = new Logger('Baileys');
  private sock?: WASocket;
  private starting = false;
  private retries = 0;
  state: BaileysState = 'connecting';
  private qr?: string;
  private me?: string;
  private heartbeat?: NodeJS.Timeout;

  constructor(private readonly authDir: string) {}

  /** Idempotent: opens the connection once; reconnects by itself. */
  start(): void {
    if (this.starting) return;
    this.starting = true;
    this.publish();
    this.heartbeat = setInterval(() => this.publish(), 20_000);
    this.heartbeat.unref();
    void this.connect();
  }

  private publish(): void {
    try {
      mkdirSync(this.authDir, { recursive: true });
      const f: StatusFile = { state: this.state, qr: this.state === 'needs-qr' ? this.qr : undefined, me: this.me, updatedAt: Date.now() };
      writeFileSync(statusPath(this.authDir), JSON.stringify(f));
    } catch (err) {
      this.logger.warn(`cannot write status: ${(err as Error).message}`);
    }
  }

  private async connect(): Promise<void> {
    try {
      const { DisconnectReason, fetchLatestBaileysVersion, makeCacheableSignalKeyStore, makeWASocket, useMultiFileAuthState } = await loadBaileys();
      mkdirSync(this.authDir, { recursive: true });
      const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
      const { version } = await fetchLatestBaileysVersion();
      const silent = pino({ level: 'silent' });
      const sock = makeWASocket({
        version,
        auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, silent) },
        logger: silent,
        printQRInTerminal: false,
        browser: ['AnytymFly', 'Chrome', '1.0'],
        connectTimeoutMs: 30_000,
        keepAliveIntervalMs: 15_000,
      });
      this.sock = sock;
      sock.ev.on('creds.update', saveCreds);
      sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
        if (qr) {
          this.state = 'needs-qr';
          this.qr = qr;
          this.publish();
          this.logger.warn('WhatsApp is not linked. Scan this QR: WhatsApp > Settings > Linked devices > Link a device');
          qrcode.generate(qr, { small: true });
        }
        if (connection === 'open') {
          this.state = 'open';
          this.qr = undefined;
          this.me = sock.user?.id?.split(/[:@]/)[0];
          this.retries = 0;
          this.publish();
          this.logger.log('WhatsApp connected');
        }
        if (connection === 'close') {
          this.state = 'connecting';
          this.publish();
          const code = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
          if (code === DisconnectReason.loggedOut) {
            this.logger.warn('WhatsApp logged out: clearing the session, a new QR will be shown');
            rmSync(this.authDir, { recursive: true, force: true });
          }
          const delay = code === DisconnectReason.connectionReplaced ? 60_000 : Math.min(3_000 * 2 ** this.retries++, 30_000);
          setTimeout(() => void this.connect(), delay);
        }
      });
    } catch (err) {
      this.state = 'connecting';
      this.logger.error(`init failed: ${(err as Error).message}`);
      setTimeout(() => void this.connect(), Math.min(3_000 * 2 ** this.retries++, 30_000));
    }
  }

  /** Whether the number has a WhatsApp account. Undefined when it cannot be checked. */
  async hasWhatsApp(toE164: string): Promise<boolean | undefined> {
    try {
      const res = await this.sock?.onWhatsApp(toE164.replace(/\D/g, ''));
      return res ? !!res[0]?.exists : undefined;
    } catch {
      return undefined;
    }
  }

  async sendText(toE164: string, text: string): Promise<string> {
    if (!this.sock) throw new Error('not started');
    const sent = await this.sock.sendMessage(`${toE164.replace(/\D/g, '')}@s.whatsapp.net`, { text });
    return sent?.key.id ?? 'baileys';
  }
}
