import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { APP_CONFIG, AppConfig } from '../../config/app.config';
import { MemoryRedisClient } from './memory-redis';

/** How often a repeating connection error is written to the log while Redis stays down. */
const ERROR_LOG_INTERVAL_MS = 30_000;

/**
 * How long ioredis waits for a half-closed socket to finish closing before it destroys it. Its default is 2 s.
 * If the server already dropped the socket, nothing ever clears that timer, so a process (or a Jest worker, which
 * gives up after 500 ms: "a worker process has failed to exit gracefully") is kept alive for the whole 2 s after
 * disconnect(). A graceful shutdown sends QUIT first, so a short wait loses nothing.
 */
const DISCONNECT_TIMEOUT_MS = 200;

/**
 * The shared Redis connection for the cache, rate limiter, idempotency and counters.
 *
 * It is built to FAIL FAST while Redis is unreachable. ioredis normally queues every command until the
 * connection comes back, so with Redis down each cache or rate-limit call stalled for seconds and a single
 * request makes several of them. Here a command is rejected immediately instead, callers fall back (the cache
 * becomes "always miss", the rate limiter follows its fail-open or fail-closed rule) and the connection keeps
 * retrying in the background.
 *
 * Connections that must WAIT for the server (BullMQ workers, Socket.IO pub/sub) are made with
 * `duplicateForBlocking()` / `duplicateForSubscriber()` and keep ioredis's normal queueing.
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  readonly client: Redis;
  private lastErrorLoggedAt = 0;
  private lastErrorText = '';
  private wasDown = false;

  /**
   * True when REDIS_URL is unset (local development): there is no Redis server, `client` is a small in-memory
   * stand-in, and the rate limiter, offer counters and queues keep their state in this process too.
   */
  readonly inMemory: boolean;

  constructor(@Inject(APP_CONFIG) cfg: AppConfig) {
    this.inMemory = !cfg.REDIS_URL;
    if (!cfg.REDIS_URL) {
      this.client = new MemoryRedisClient() as unknown as Redis;
      return;
    }
    this.client = new Redis(cfg.REDIS_URL, {
      lazyConnect: true, // connected explicitly in onModuleInit, so the fail-fast mode below is safe
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 2_000,
      enableReadyCheck: true,
      retryStrategy: (times) => Math.min(times * 200, 3000),
      disconnectTimeout: DISCONNECT_TIMEOUT_MS, // inherited by duplicate(), so BullMQ and pub/sub connections too
    });
    this.client.on('error', (err) => this.onError(err));
    this.client.on('ready', () => {
      if (this.wasDown) this.logger.log('Redis connection restored');
      this.wasDown = false;
    });
  }

  /** True while the shared connection can take commands. */
  get available(): boolean {
    return this.client.status === 'ready';
  }

  /** Connects before the app starts serving. A Redis that is not there yet must not stop the app from starting. */
  async onModuleInit(): Promise<void> {
    if (this.inMemory) {
      this.logger.log(
        'REDIS_URL is not set: running in local mode. The cache, rate limits, queues and background jobs live inside this process and reset when it restarts. Set REDIS_URL to use Redis.',
      );
      return;
    }
    try {
      await this.client.connect();
    } catch (err) {
      this.wasDown = true;
      this.logger.warn(
        `Redis is not reachable (${this.lastErrorText || describeError(err)}). The cache and rate limiting are bypassed, and queues, events and realtime are down, until it is back. Retrying in the background.`,
      );
    }
  }

  /** Dedicated connection for BullMQ (it requires maxRetriesPerRequest: null): waits for the server rather than failing fast. */
  duplicateForBlocking(): Redis {
    this.requireServer();
    return this.client.duplicate({ maxRetriesPerRequest: null, lazyConnect: false, enableOfflineQueue: true });
  }

  /** Dedicated connection for pub/sub subscribers and the Socket.IO adapter: waits for the server rather than failing fast. */
  duplicateForSubscriber(): Redis {
    this.requireServer();
    return this.client.duplicate({ maxRetriesPerRequest: null, lazyConnect: false, enableOfflineQueue: true });
  }

  private requireServer(): void {
    if (this.inMemory) throw new Error('This needs a Redis server: set REDIS_URL');
  }

  async onModuleDestroy(): Promise<void> {
    if (this.inMemory) return void (this.client as unknown as MemoryRedisClient).disconnect();
    if (this.client.status === 'ready') await this.client.quit().catch(() => undefined);
    this.client.disconnect(); // also stops the reconnect timer when Redis never came up
  }

  private onError(err: Error): void {
    this.wasDown = true;
    this.lastErrorText = describeError(err);
    const now = Date.now();
    // A down Redis raises an error on every retry; say so once in a while, not every few seconds.
    if (now - this.lastErrorLoggedAt < ERROR_LOG_INTERVAL_MS) return;
    this.lastErrorLoggedAt = now;
    this.logger.warn(`Redis error: ${this.lastErrorText}`);
  }
}

/** Node reports a failed connect to a name that resolves to both IPv4 and IPv6 as an AggregateError with an empty message. */
function describeError(err: unknown): string {
  const e = err as Error & { code?: string; errors?: Error[] };
  return e.message || e.errors?.map((x) => x.message).filter(Boolean).join('; ') || e.code || e.name || 'unknown error';
}
