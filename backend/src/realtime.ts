import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { Logger, LoggerModule } from 'nestjs-pino';
import { prepareEnvironment } from './bootstrap';
import { APP_CONFIG, AppConfig, loadConfig } from './config/app.config';
import { INFRA_MODULES } from './common/infra-modules';
import { RedisService } from './common/redis/redis.service';
import { RealtimeGatewayModule, RedisIoAdapter } from './modules/comms';
import { LoyaltyModule } from './modules/loyalty';

@Module({
  imports: [
    LoggerModule.forRootAsync({ inject: [APP_CONFIG], useFactory: (cfg: AppConfig) => ({ pinoHttp: { level: cfg.LOG_LEVEL } }) }),
    ...INFRA_MODULES,
    RealtimeGatewayModule,
    // Global module the API loads with everything else; PaymentsModule (pulled in by the gateway) needs its LoyaltyService.
    LoyaltyModule,
  ],
})
class RealtimeAppModule {}

/**
 * Realtime service: its own deployable (WebSocket connections are long-lived
 * and scale differently from the REST API). Same codebase, Redis adapter so
 * any number of instances share rooms.
 */
async function bootstrap(): Promise<void> {
  await prepareEnvironment();
  const cfg = loadConfig();
  if (!cfg.redisEnabled) {
    // The API publishes live pushes through Redis; without it there is nothing for this service to deliver.
    console.log('REDIS_URL is not set: the realtime service needs Redis, so it is not started. Chat still works; it just does not push live.');
    return;
  }
  const app = await NestFactory.create(RealtimeAppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.useWebSocketAdapter(new RedisIoAdapter(app, app.get(RedisService)));
  app.enableShutdownHooks();
  await app.listen(cfg.REALTIME_PORT);
}

void bootstrap();
