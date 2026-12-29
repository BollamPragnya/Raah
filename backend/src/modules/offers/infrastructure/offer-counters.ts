import { Injectable } from '@nestjs/common';
import { RedisService } from '../../../common/redis/redis.service';

// Atomic "take one if under the limit". The counter is seeded from the durable
// redemption count the first time, so a Redis flush can't grant extra uses.
const TAKE = `
local key = KEYS[1]
local limit = tonumber(ARGV[1])
local seed = tonumber(ARGV[2])
if redis.call('EXISTS', key) == 0 then redis.call('SET', key, seed) end
local cur = tonumber(redis.call('GET', key))
if cur + 1 > limit then return -1 end
return redis.call('INCR', key)
`;

const GIVE_BACK = `
local cur = tonumber(redis.call('GET', KEYS[1]) or '0')
if cur > 0 then return redis.call('DECR', KEYS[1]) end
return 0
`;

/** Redis atomic counters enforcing usage limits and flash-deal quantities under load. */
@Injectable()
export class OfferCounters {
  /** Counters used instead of Redis when there is none (local development). */
  private readonly local = new Map<string, number>();

  constructor(private readonly redis: RedisService) {}

  /** @returns true if a unit was taken, false if the limit is exhausted. */
  async take(key: string, limit: number, seed: number): Promise<boolean> {
    if (this.redis.inMemory) {
      const cur = this.local.get(key) ?? seed;
      if (cur + 1 > limit) return false;
      this.local.set(key, cur + 1);
      return true;
    }
    const r = (await this.redis.client.eval(TAKE, 1, `offer:${key}`, limit, seed)) as number;
    return r !== -1;
  }

  async giveBack(key: string): Promise<void> {
    if (this.redis.inMemory) {
      const cur = this.local.get(key) ?? 0;
      if (cur > 0) this.local.set(key, cur - 1);
      return;
    }
    await this.redis.client.eval(GIVE_BACK, 1, `offer:${key}`);
  }

  async used(key: string): Promise<number | undefined> {
    if (this.redis.inMemory) return this.local.get(key);
    const v = await this.redis.client.get(`offer:${key}`);
    return v === null ? undefined : Number(v);
  }
}
