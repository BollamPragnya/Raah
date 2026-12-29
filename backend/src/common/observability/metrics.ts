import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Counter, Histogram, Registry, collectDefaultMetrics } from 'prom-client';
import { Observable, tap } from 'rxjs';

export const registry = new Registry();
collectDefaultMetrics({ register: registry });

/** RED metrics per endpoint: Rate, Errors, Duration. */
export const httpRequests = new Counter({
  name: 'http_requests_total',
  help: 'HTTP requests',
  labelNames: ['method', 'route', 'status'],
  registers: [registry],
});
export const httpDuration = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [registry],
});

/** Business metrics (bookings/min etc.). Increment from application services. */
export const businessEvents = new Counter({
  name: 'business_events_total',
  help: 'Business events, e.g. booking_confirmed, payment_captured',
  labelNames: ['event'],
  registers: [registry],
});
export const countBusinessEvent = (event: string): void => businessEvents.inc({ event });

@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const end = httpDuration.startTimer();
    const record = (status: number) => {
      const labels = { method: req.method, route: req.route?.path ?? 'unmatched', status: String(status) };
      httpRequests.inc(labels);
      end(labels);
    };
    return next.handle().pipe(
      tap({
        next: () => record(res.statusCode),
        error: (err: { status?: number; getStatus?: () => number }) =>
          record(err.getStatus?.() ?? err.status ?? 500),
      }),
    );
  }
}
