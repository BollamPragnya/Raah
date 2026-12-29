interface Entry {
  value: string | Set<string>;
  expiresAt?: number;
}

/**
 * The few Redis commands the cache, the hold mirror and the health check use, kept in this process's memory.
 * It is what `RedisService.client` is when REDIS_URL is unset (local development), so none of that code
 * has to know. Entries expire like Redis keys and everything is gone when the process restarts.
 */
export class MemoryRedisClient {
  readonly status = 'ready';
  private readonly entries = new Map<string, Entry>();
  private readonly sweeper: NodeJS.Timeout;

  constructor() {
    // Expired keys are dropped lazily on read; this keeps keys nobody reads again from piling up.
    this.sweeper = setInterval(() => this.sweep(), 60_000);
    this.sweeper.unref();
  }

  async get(key: string): Promise<string | null> {
    const e = this.live(key);
    return typeof e?.value === 'string' ? e.value : null;
  }

  async set(key: string, value: string, mode?: 'EX', seconds?: number): Promise<'OK'> {
    this.entries.set(key, { value, expiresAt: mode === 'EX' && seconds ? Date.now() + seconds * 1000 : undefined });
    return 'OK';
  }

  async del(...keys: string[]): Promise<number> {
    return keys.reduce((n, k) => n + (this.live(k) && this.entries.delete(k) ? 1 : 0), 0);
  }

  async sadd(key: string, ...members: string[]): Promise<number> {
    let e = this.live(key);
    if (!e || typeof e.value === 'string') {
      e = { value: new Set<string>() };
      this.entries.set(key, e);
    }
    const set = e.value as Set<string>;
    const before = set.size;
    for (const m of members) set.add(m);
    return set.size - before;
  }

  async smembers(key: string): Promise<string[]> {
    const e = this.live(key);
    return e && typeof e.value !== 'string' ? [...e.value] : [];
  }

  async expire(key: string, seconds: number): Promise<number> {
    const e = this.live(key);
    if (!e) return 0;
    e.expiresAt = Date.now() + seconds * 1000;
    return 1;
  }

  async ping(): Promise<'PONG'> {
    return 'PONG';
  }

  /** Nobody can be subscribed: the realtime service is a separate process and does not run in local mode. */
  async publish(): Promise<number> {
    return 0;
  }

  /** Queues the commands and runs them in order on exec(), like a Redis MULTI. */
  multi(): MemoryPipeline {
    return new MemoryPipeline(this);
  }

  /** Stops the sweep timer (the process may then exit). */
  disconnect(): void {
    clearInterval(this.sweeper);
  }

  private live(key: string): Entry | undefined {
    const e = this.entries.get(key);
    if (e?.expiresAt !== undefined && e.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return e;
  }

  private sweep(): void {
    for (const key of [...this.entries.keys()]) this.live(key);
  }
}

class MemoryPipeline {
  private readonly steps: Array<() => Promise<unknown>> = [];

  constructor(private readonly client: MemoryRedisClient) {}

  set(...args: Parameters<MemoryRedisClient['set']>): this {
    this.steps.push(() => this.client.set(...args));
    return this;
  }

  sadd(...args: Parameters<MemoryRedisClient['sadd']>): this {
    this.steps.push(() => this.client.sadd(...args));
    return this;
  }

  expire(...args: Parameters<MemoryRedisClient['expire']>): this {
    this.steps.push(() => this.client.expire(...args));
    return this;
  }

  async exec(): Promise<Array<[null, unknown]>> {
    const results: Array<[null, unknown]> = [];
    for (const step of this.steps) results.push([null, await step()]);
    return results;
  }
}
