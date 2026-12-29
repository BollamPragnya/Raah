import { CanActivate, ExecutionContext, Injectable, Logger, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { AppError } from '../errors/app-error';
import { clientIp } from '../context/correlation-id.middleware';
import { SlidingWindowLimiter } from './sliding-window.limiter';

export type RateLimitSubject = 'ip' | 'user' | 'phone';

export interface RateLimitRule {
  /** Namespace so limits on different routes don't share counters. */
  name: string;
  limit: number;
  windowSeconds: number;
  /** Each subject gets its own counter; a request is blocked if any is exhausted. */
  by: RateLimitSubject[];
  /** OTP/login abuse should block when Redis is down; general traffic should not. */
  failClosed?: boolean;
}

export const RATE_LIMIT_KEY = 'rate-limit-rules';
export const RateLimit = (...rules: RateLimitRule[]) => SetMetadata(RATE_LIMIT_KEY, rules);

/** Redis sliding window per IP + per user + per phone number. */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly logger = new Logger(RateLimitGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: SlidingWindowLimiter,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rules = this.reflector.getAllAndOverride<RateLimitRule[] | undefined>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!rules?.length) return true;

    const http = context.switchToHttp();
    const req = http.getRequest<Request & { user?: { sub?: string } }>();
    const res = http.getResponse<Response>();

    for (const rule of rules) {
      for (const subject of rule.by) {
        const id = this.subjectId(subject, req);
        if (!id) continue;
        try {
          const r = await this.limiter.hit(`${rule.name}:${subject}:${id}`, rule.limit, rule.windowSeconds);
          if (!r.allowed) {
            res.setHeader('Retry-After', String(r.retryAfterSeconds));
            throw new AppError('RATE_LIMITED', `Retry in ${r.retryAfterSeconds}s`, {
              retryAfterSeconds: r.retryAfterSeconds,
            });
          }
        } catch (err) {
          if (err instanceof AppError) throw err;
          this.logger.warn(`rate limiter unavailable: ${(err as Error).message}`);
          if (rule.failClosed) throw new AppError('SERVICE_UNAVAILABLE');
        }
      }
    }
    return true;
  }

  private subjectId(subject: RateLimitSubject, req: Request & { user?: { sub?: string } }): string | undefined {
    switch (subject) {
      case 'ip':
        return clientIp(req);
      case 'user':
        return req.user?.sub;
      case 'phone': {
        const phone = (req.body as { phone?: unknown } | undefined)?.phone;
        return typeof phone === 'string' ? phone.replace(/\D/g, '').slice(-10) : undefined;
      }
    }
  }
}
