import { MiddlewareConsumer, Module, NestModule, ValidationPipe } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { APP_CONFIG, AppConfig } from './config/app.config';
import { JwtAuthGuard, RolesGuard } from './common/auth/auth.guards';
import { TenantGuard } from './common/tenant/tenant.guard';
import { CorrelationIdMiddleware } from './common/context/correlation-id.middleware';
import { currentCorrelationId } from './common/context/request-context';
import { ProblemDetailsFilter } from './common/errors/problem-details.filter';
import { IdempotencyInterceptor } from './common/idempotency/idempotency.interceptor';
import { INFRA_MODULES } from './common/infra-modules';
import { HealthController } from './common/observability/health.controller';
import { MetricsInterceptor } from './common/observability/metrics';
import { RateLimitGuard } from './common/rate-limit/rate-limit.guard';
import { FEATURE_MODULES } from './modules/feature-modules';

export const pinoModule = LoggerModule.forRootAsync({
  inject: [APP_CONFIG],
  useFactory: (cfg: AppConfig) => ({
    pinoHttp: {
      level: cfg.LOG_LEVEL,
      // JSON logs in every environment; pipe through pino-pretty locally if desired.
      genReqId: (req) => (req as { correlationId?: string }).correlationId ?? currentCorrelationId() ?? '',
      customProps: () => ({ correlationId: currentCorrelationId() }),
      redact: ['req.headers.authorization', 'req.headers.cookie', 'req.body.password', 'req.body.code'],
      autoLogging: { ignore: (req) => (req.url ?? '').includes('/health') || (req.url ?? '').includes('/metrics') },
    },
  }),
});

@Module({
  imports: [pinoModule, ...INFRA_MODULES, ...FEATURE_MODULES],
  controllers: [HealthController],
  providers: [
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    },
    // Order matters: authenticate, authorise by role, then rate limit (needs req.user).
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: TenantGuard },
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_INTERCEPTOR, useClass: MetricsInterceptor },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*');
  }
}
