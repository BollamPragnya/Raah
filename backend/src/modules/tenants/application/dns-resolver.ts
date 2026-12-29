import { Injectable } from '@nestjs/common';
import { promises as dns } from 'node:dns';

/** DNS lookups behind one small class, so tests can answer them without a network. */
@Injectable()
export class DnsResolver {
  /** TXT records at `name`, each joined into one string. Empty when there are none. */
  async txt(name: string): Promise<string[]> {
    try {
      return (await dns.resolveTxt(name)).map((parts) => parts.join(''));
    } catch {
      return [];
    }
  }

  async cname(name: string): Promise<string[]> {
    try {
      return (await dns.resolveCname(name)).map((c) => c.toLowerCase().replace(/\.$/, ''));
    } catch {
      return [];
    }
  }

  async a(name: string): Promise<string[]> {
    try {
      return await dns.resolve4(name);
    } catch {
      return [];
    }
  }
}
