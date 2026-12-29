import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';

export interface CacheOptions {
  ttlSeconds: number;
  /** Tags let an admin publish invalidate many keys at once (e.g. "destination:goa"). */
  tags?: string[];
}

/**
 * Read-through Redis cache with tag invalidation. A Redis outage degrades to
 * "always miss" instead of failing the request.
 */
@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name);
  private readonly inflight = new Map<string, Promise<unknown>>();

  constructor(private readonly redis: RedisService) {}

  async wrap<T>(key: string, opts: CacheOptions, loader: () => Promise<T>): Promise<T> {
    const fullKey = `cache:${key}`;
    const hit = await this.get<T>(fullKey);
    if (hit !== undefined) return hit;

    // Collapse concurrent misses for the same key (cache-stampede protection).
    const pending = this.inflight.get(fullKey) as Promise<T> | undefined;
    if (pending) return pending;

    const p = (async () => {
      try {
        const value = await loader();
        await this.set(fullKey, value, opts);
        return value;
      } finally {
        this.inflight.delete(fullKey);
      }
    })();
    this.inflight.set(fullKey, p);
    return p;
  }

  async get<T>(fullKey: string): Promise<T | undefined> {
    try {
      const raw = await this.redis.client.get(fullKey);
      return raw === null ? undefined : (JSON.parse(raw) as T);
    } catch (err) {
      this.logger.warn(`cache get failed: ${(err as Error).message}`);
      return undefined;
    }
  }

  async set(fullKey: string, value: unknown, opts: CacheOptions): Promise<void> {
    try {
      const pipeline = this.redis.client.multi().set(fullKey, JSON.stringify(value), 'EX', opts.ttlSeconds);
      for (const tag of opts.tags ?? []) {
        pipeline.sadd(`cache-tag:${tag}`, fullKey).expire(`cache-tag:${tag}`, opts.ttlSeconds * 2 + 60);
      }
      await pipeline.exec();
    } catch (err) {
      this.logger.warn(`cache set failed: ${(err as Error).message}`);
    }
  }

  async invalidateTags(...tags: string[]): Promise<number> {
    let removed = 0;
    try {
      for (const tag of tags) {
        const tagKey = `cache-tag:${tag}`;
        const keys = await this.redis.client.smembers(tagKey);
        if (keys.length) removed += await this.redis.client.del(...keys);
        await this.redis.client.del(tagKey);
      }
    } catch (err) {
      this.logger.warn(`cache invalidate failed: ${(err as Error).message}`);
    }
    return removed;
  }

  async del(key: string): Promise<void> {
    await this.redis.client.del(`cache:${key}`).catch(() => undefined);
  }
}
