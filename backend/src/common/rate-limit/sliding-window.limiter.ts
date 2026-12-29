import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RedisService } from '../redis/redis.service';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

// Atomic sliding window log: drop old entries, count, add if under the limit.
const LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)
if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retry = window
  if oldest[2] then retry = math.max(1, math.ceil((tonumber(oldest[2]) + window - now) / 1000)) end
  return {0, 0, retry}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return {1, limit - count - 1, 0}
`;

@Injectable()
export class SlidingWindowLimiter {
  /** Request times per key, used instead of Redis when there is none (local development). */
  private readonly local = new Map<string, number[]>();

  constructor(private readonly redis: RedisService) {}

  async hit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    if (this.redis.inMemory) return this.hitLocal(key, limit, windowSeconds * 1000);
    const res = (await this.redis.client.eval(
      LUA,
      1,
      `rl:${key}`,
      Date.now(),
      windowSeconds * 1000,
      limit,
      randomUUID(),
    )) as [number, number, number];
    return { allowed: res[0] === 1, remaining: res[1], retryAfterSeconds: res[2] };
  }

  /** The same sliding window log as the Lua script above, kept in memory. */
  private hitLocal(key: string, limit: number, windowMs: number): RateLimitResult {
    const now = Date.now();
    const hits = (this.local.get(key) ?? []).filter((t) => t > now - windowMs);
    if (hits.length >= limit) {
      this.local.set(key, hits);
      return { allowed: false, remaining: 0, retryAfterSeconds: Math.max(1, Math.ceil((hits[0]! + windowMs - now) / 1000)) };
    }
    hits.push(now);
    this.local.set(key, hits);
    if (this.local.size > 10_000) this.dropIdleKeys(now);
    return { allowed: true, remaining: limit - hits.length, retryAfterSeconds: 0 };
  }

  /** Keys are per IP/phone, so a long-running dev server would otherwise keep every one it has ever seen. */
  private dropIdleKeys(now: number): void {
    for (const [k, hits] of this.local) if (hits.length === 0 || hits[hits.length - 1]! < now - 3_600_000) this.local.delete(k);
  }
}
