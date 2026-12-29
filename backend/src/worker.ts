import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { prepareEnvironment } from './bootstrap';
import { loadConfig } from './config/app.config';

/**
 * Worker process: same codebase and modules as the API, but no HTTP listener.
 * BullMQ processors and scheduled jobs register because ENABLE_WORKERS=true.
 */
async function bootstrap(): Promise<void> {
  process.env.ENABLE_WORKERS = 'true';
  await prepareEnvironment();
  if (!loadConfig().redisEnabled) {
    // The in-memory queues belong to the API process, so a second process could never see their jobs.
    console.log('REDIS_URL is not set, so the API process runs the background jobs itself. A separate worker is not needed.');
    return;
  }
  const { AppModule } = await import('./app.module');
  const app = await NestFactory.createApplicationContext(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
}

void bootstrap();
