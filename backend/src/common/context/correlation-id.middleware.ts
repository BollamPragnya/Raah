import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { CORRELATION_HEADER, runWithContext } from './request-context';

/**
 * One correlation ID per request, carried web -> API -> worker -> supplier.
 * Accepts an inbound `x-correlation-id` (from web/app) or mints one.
 */
@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const inbound = req.header(CORRELATION_HEADER);
    const correlationId = inbound && /^[\w.-]{8,64}$/.test(inbound) ? inbound : randomUUID();
    res.setHeader(CORRELATION_HEADER, correlationId);
    (req as Request & { correlationId?: string }).correlationId = correlationId;
    runWithContext({ correlationId, ip: clientIp(req) }, next);
  }
}

export function clientIp(req: Request): string {
  const fwd = req.header('x-forwarded-for');
  if (fwd) return fwd.split(',')[0]!.trim();
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}
