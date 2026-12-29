import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IdempotencyKey, Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { Observable, from } from 'rxjs';
import { uuid7 } from '../ids/uuid7';
import { clientIp } from '../context/correlation-id.middleware';
import { sha256 } from '../crypto/hash';
import { AppError } from '../errors/app-error';
import { PrismaService } from '../prisma/prisma.service';

export const IDEMPOTENT_KEY = 'idempotent-options';
export interface IdempotentOptions {
  /** Reject the request when the header is missing (default true). */
  required?: boolean;
}
/** Use on every POST that creates money or inventory. Keys are kept 24 h. */
export const Idempotent = (opts: IdempotentOptions = {}) => SetMetadata(IDEMPOTENT_KEY, { required: true, ...opts });

const TTL_MS = 24 * 3600 * 1000;
const IN_PROGRESS_LEASE_MS = 60_000;

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const opts = this.reflector.get<IdempotentOptions | undefined>(IDEMPOTENT_KEY, context.getHandler());
    if (!opts) return next.handle();
    return from(this.run(context, next, opts));
  }

  private async run(context: ExecutionContext, next: CallHandler, opts: IdempotentOptions): Promise<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request & { user?: { sub?: string } }>();
    const res = http.getResponse<Response>();

    const key = req.header('idempotency-key');
    if (!key) {
      if (opts.required) throw new AppError('IDEMPOTENCY_KEY_REQUIRED');
      return next.handle().toPromise();
    }
    if (!/^[\w.:-]{8,128}$/.test(key)) throw new AppError('VALIDATION_FAILED', 'Malformed Idempotency-Key');

    const scope = `${req.user?.sub ?? clientIp(req)}:${req.method}:${req.route?.path ?? req.path}`;
    const requestHash = sha256(`${req.method}|${req.originalUrl}|${JSON.stringify(req.body ?? {})}`);

    const existing = await this.claim(scope, key, requestHash);
    if (existing) {
      if (existing.requestHash !== requestHash) throw new AppError('IDEMPOTENCY_KEY_REUSED');
      if (existing.status === 'COMPLETED') {
        res.setHeader('Idempotent-Replayed', 'true');
        res.status(existing.responseStatus ?? 200);
        return existing.responseBody;
      }
      throw new AppError('IDEMPOTENCY_IN_PROGRESS');
    }

    try {
      const body = await next.handle().toPromise();
      await this.prisma.idempotencyKey.update({
        where: { scope_key: { scope, key } },
        data: {
          status: 'COMPLETED',
          responseStatus: res.statusCode,
          responseBody: (body ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        },
      });
      return body;
    } catch (err) {
      // Failed attempts don't poison the key: the client may retry with it.
      await this.prisma.idempotencyKey.delete({ where: { scope_key: { scope, key } } }).catch(() => undefined);
      throw err;
    }
  }

  /** Returns undefined when this request now owns the key, else the existing record. */
  private async claim(scope: string, key: string, requestHash: string): Promise<IdempotencyKey | undefined> {
    const now = Date.now();
    try {
      await this.prisma.idempotencyKey.create({
        data: { id: uuid7(), scope, key, requestHash, status: 'IN_PROGRESS', expiresAt: new Date(now + TTL_MS) },
      });
      return undefined;
    } catch (err) {
      if ((err as { code?: string }).code !== 'P2002') throw err;
    }
    const existing = await this.prisma.idempotencyKey.findUnique({ where: { scope_key: { scope, key } } });
    if (!existing) return this.claim(scope, key, requestHash); // deleted between create and read
    const stale =
      existing.status === 'IN_PROGRESS' && now - existing.createdAt.getTime() > IN_PROGRESS_LEASE_MS;
    if (existing.expiresAt.getTime() < now || stale) {
      await this.prisma.idempotencyKey.delete({ where: { scope_key: { scope, key } } }).catch(() => undefined);
      return this.claim(scope, key, requestHash);
    }
    return existing;
  }
}
