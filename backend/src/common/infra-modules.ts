import { AppConfigModule } from '../config/config.module';
import { AuditModule } from './audit/audit.module';
import { AuthCommonModule } from './auth/auth-common.module';
import { CacheModule } from './cache/cache.module';
import { CryptoModule } from './crypto/crypto.module';
import { FilesModule } from './files/files.module';
import { IdempotencyModule } from './idempotency/idempotency.module';
import { OutboxModule } from './outbox/outbox.module';
import { PrismaModule } from './prisma/prisma.module';
import { QueueModule } from './queue/queue.module';
import { RateLimitModule } from './rate-limit/rate-limit.module';
import { RedisModule } from './redis/redis.module';
import { StorageModule } from './storage/storage.module';
import { SiteAttributionModule } from './tenant/site-attribution';

/** The shared (global) infrastructure every process needs: API, worker and realtime service alike. */
export const INFRA_MODULES = [
  AppConfigModule,
  PrismaModule,
  RedisModule,
  CacheModule,
  QueueModule,
  OutboxModule,
  RateLimitModule,
  IdempotencyModule,
  CryptoModule,
  StorageModule.forRoot(),
  FilesModule,
  AuditModule,
  AuthCommonModule,
  SiteAttributionModule,
];
