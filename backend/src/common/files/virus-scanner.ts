import { Inject, Injectable, Logger } from '@nestjs/common';
import { createConnection } from 'node:net';
import { APP_CONFIG, AppConfig } from '../../config/app.config';

export type ScanVerdict = { status: 'CLEAN' } | { status: 'INFECTED'; signature: string } | { status: 'ERROR'; reason: string };

export interface VirusScanner {
  scan(data: Buffer): Promise<ScanVerdict>;
}

export const VIRUS_SCANNER = Symbol('VIRUS_SCANNER');

/** Parses clamd's reply: "stream: OK", "stream: Eicar-Test-Signature FOUND", "... ERROR". */
export function parseClamReply(reply: string): ScanVerdict {
  const text = reply.replace(/\0/g, '').trim();
  if (/\bOK$/.test(text)) return { status: 'CLEAN' };
  const found = /^stream:\s*(.+?)\s+FOUND$/.exec(text);
  if (found) return { status: 'INFECTED', signature: found[1]! };
  return { status: 'ERROR', reason: text || 'empty reply from clamd' };
}

/**
 * ClamAV daemon over TCP using the INSTREAM protocol:
 *   "zINSTREAM\0" then repeated [4-byte big-endian length][bytes], ended by a zero-length chunk.
 */
@Injectable()
export class ClamAvScanner implements VirusScanner {
  private readonly logger = new Logger(ClamAvScanner.name);
  private static readonly CHUNK = 64 * 1024;

  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  scan(data: Buffer): Promise<ScanVerdict> {
    const host = this.cfg.CLAMAV_HOST;
    if (!host) return this.unconfigured();

    return new Promise((resolve) => {
      const socket = createConnection({ host, port: this.cfg.CLAMAV_PORT, timeout: 30_000 });
      const reply: Buffer[] = [];
      const done = (v: ScanVerdict) => {
        socket.destroy();
        resolve(v);
      };
      socket.on('error', (e) => done({ status: 'ERROR', reason: `clamd: ${e.message}` }));
      socket.on('timeout', () => done({ status: 'ERROR', reason: 'clamd timed out' }));
      socket.on('data', (d) => reply.push(d));
      socket.on('end', () => resolve(parseClamReply(Buffer.concat(reply).toString('utf8'))));
      socket.on('connect', () => {
        socket.write('zINSTREAM\0');
        for (let i = 0; i < data.length; i += ClamAvScanner.CHUNK) {
          const chunk = data.subarray(i, i + ClamAvScanner.CHUNK);
          const len = Buffer.alloc(4);
          len.writeUInt32BE(chunk.length);
          socket.write(len);
          socket.write(chunk);
        }
        socket.write(Buffer.alloc(4)); // zero-length chunk = end of stream
      });
    });
  }

  private async unconfigured(): Promise<ScanVerdict> {
    // Fail CLOSED in production: an unscanned passport scan must never reach staff.
    if (this.cfg.isProduction) return { status: 'ERROR', reason: 'CLAMAV_HOST is not configured' };
    this.logger.warn('CLAMAV_HOST not set: treating upload as clean (development only)');
    return { status: 'CLEAN' };
  }
}
