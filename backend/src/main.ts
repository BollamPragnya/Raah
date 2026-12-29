import { NestFactory } from '@nestjs/core';
import { SwaggerModule } from '@nestjs/swagger';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { buildOpenApi, prepareEnvironment, securityHeaders } from './bootstrap';
import { loadConfig } from './config/app.config';

async function bootstrap(): Promise<void> {
  await prepareEnvironment();
  const cfg = loadConfig();

  const { AppModule } = await import('./app.module');
  // rawBody: payment webhooks verify HMAC signatures over the exact bytes received.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true, rawBody: true });
  app.useLogger(app.get(Logger));
  app.set('trust proxy', 1);
  // Partner/review file uploads arrive as base64 JSON (capped per route); the default 100kb would reject them.
  app.useBodyParser('json', { limit: '6mb' });
  app.use(securityHeaders);
  app.setGlobalPrefix(cfg.API_PREFIX);
  app.enableCors({ origin: cfg.corsOrigins, credentials: true, exposedHeaders: ['x-correlation-id', 'Idempotent-Replayed'] });
  app.enableShutdownHooks();

  if (!cfg.isProduction) SwaggerModule.setup('docs', app, buildOpenApi(app));

  await app.listen(cfg.PORT);
}

void bootstrap();
