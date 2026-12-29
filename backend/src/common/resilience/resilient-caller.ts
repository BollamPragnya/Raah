import CircuitBreaker from 'opossum';
import { AppError } from '../errors/app-error';

export interface ResilienceOptions {
  /** Per-attempt timeout. */
  timeoutMs: number;
  /** Extra attempts after the first (retries use exponential backoff + full jitter). */
  retries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  /** Bulkhead: max concurrent calls to this dependency. */
  maxConcurrent: number;
  /** Bulkhead queue length before shedding load. */
  maxQueued: number;
  /** Circuit opens when this % of calls fail within the rolling window. */
  errorThresholdPercentage: number;
  resetTimeoutMs: number;
  volumeThreshold: number;
}

export const DEFAULT_RESILIENCE: ResilienceOptions = {
  timeoutMs: 8_000,
  retries: 2,
  baseDelayMs: 200,
  maxDelayMs: 2_000,
  maxConcurrent: 20,
  maxQueued: 50,
  errorThresholdPercentage: 50,
  resetTimeoutMs: 15_000,
  volumeThreshold: 10,
};

/** Exponential backoff with full jitter. */
export function backoffDelay(attempt: number, base: number, max: number, rand: () => number = Math.random): number {
  return Math.floor(rand() * Math.min(max, base * 2 ** attempt));
}

class Bulkhead {
  private active = 0;
  private readonly waiters: Array<() => void> = [];
  constructor(
    private readonly maxConcurrent: number,
    private readonly maxQueued: number,
  ) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent) {
      if (this.waiters.length >= this.maxQueued) throw new AppError('SUP_UNAVAILABLE', 'Bulkhead full');
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.waiters.shift()?.();
    }
  }
}

export interface CallOptions<T> {
  /** Return a stale/cached value when the circuit is open or all retries fail. */
  fallback?: () => Promise<T | undefined>;
  /** Errors that must not be retried (e.g. 4xx validation from the supplier). */
  isRetryable?: (err: unknown) => boolean;
}

/**
 * One instance per supplier: timeout + retry with jitter + circuit breaker +
 * bulkhead + cached fallback, so one slow supplier never takes the site down.
 */
export class ResilientCaller {
  private readonly opts: ResilienceOptions;
  private readonly bulkhead: Bulkhead;
  private readonly breaker: CircuitBreaker<[() => Promise<unknown>], unknown>;

  constructor(
    readonly name: string,
    options: Partial<ResilienceOptions> = {},
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {
    this.opts = { ...DEFAULT_RESILIENCE, ...options };
    this.bulkhead = new Bulkhead(this.opts.maxConcurrent, this.opts.maxQueued);
    this.breaker = new CircuitBreaker((fn: () => Promise<unknown>) => fn(), {
      name,
      timeout: false, // timeout is applied per attempt below
      errorThresholdPercentage: this.opts.errorThresholdPercentage,
      resetTimeout: this.opts.resetTimeoutMs,
      volumeThreshold: this.opts.volumeThreshold,
      rollingCountTimeout: 30_000,
    });
  }

  get state(): 'open' | 'half-open' | 'closed' {
    return this.breaker.opened ? 'open' : this.breaker.halfOpen ? 'half-open' : 'closed';
  }

  async call<T>(fn: (signal: AbortSignal) => Promise<T>, options: CallOptions<T> = {}): Promise<T> {
    const isRetryable = options.isRetryable ?? (() => true);
    try {
      return await this.bulkhead.run(async () => {
        let lastErr: unknown;
        for (let attempt = 0; attempt <= this.opts.retries; attempt++) {
          try {
            return (await this.breaker.fire(() => this.withTimeout(fn))) as T;
          } catch (err) {
            lastErr = err;
            if (this.breaker.opened || !isRetryable(err) || attempt === this.opts.retries) break;
            await this.sleep(backoffDelay(attempt, this.opts.baseDelayMs, this.opts.maxDelayMs));
          }
        }
        throw lastErr;
      });
    } catch (err) {
      const fallback = await options.fallback?.();
      if (fallback !== undefined) return fallback;
      if (err instanceof AppError) throw err;
      throw new AppError('SUP_UNAVAILABLE', `${this.name}: ${(err as Error).message}`);
    }
  }

  private withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const ac = new AbortController();
    let timer: NodeJS.Timeout;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        ac.abort();
        reject(new Error(`timeout after ${this.opts.timeoutMs}ms`));
      }, this.opts.timeoutMs);
    });
    return Promise.race([fn(ac.signal), timeout]).finally(() => clearTimeout(timer));
  }

  shutdown(): void {
    this.breaker.shutdown();
  }
}
