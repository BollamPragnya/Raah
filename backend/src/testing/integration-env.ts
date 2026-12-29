import { loadConfig } from '../config/app.config';
import { OutboxService } from '../common/outbox/outbox.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { RedisService } from '../common/redis/redis.service';

/**
 * Helpers for *.int-spec.ts: real PostgreSQL (TEST_DATABASE_URL, e.g. the
 * embedded one from scripts/dev-postgres.mjs), in-memory stand-in for Redis.
 */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:54329/anytymfly?schema=public';

export function testConfig(over: Record<string, string> = {}) {
  return loadConfig({ ...process.env, NODE_ENV: 'test', DATABASE_URL: TEST_DATABASE_URL, ...over } as NodeJS.ProcessEnv);
}

export async function createPrisma(): Promise<PrismaService> {
  const prisma = new PrismaService(testConfig());
  await prisma.$connect();
  return prisma;
}

/** Minimal in-memory Redis covering what services use in tests. */
export class FakeRedis {
  readonly store = new Map<string, string>();
  readonly client = {
    set: async (key: string, value: string) => {
      this.store.set(key, value);
      return 'OK';
    },
    get: async (key: string) => this.store.get(key) ?? null,
    del: async (...keys: string[]) => keys.reduce((n, k) => n + (this.store.delete(k) ? 1 : 0), 0),
    incr: async (key: string) => {
      const n = Number(this.store.get(key) ?? 0) + 1;
      this.store.set(key, String(n));
      return n;
    },
    ping: async () => 'PONG',
    publish: async () => 0, // nobody is subscribed in tests
  };
}

export const fakeRedis = (): RedisService => new FakeRedis() as unknown as RedisService;
export const outbox = (): OutboxService => new OutboxService();

export const uid = (): string => require('node:crypto').randomUUID();
