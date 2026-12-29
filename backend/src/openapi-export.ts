/**
 * Writes the OpenAPI document without needing PostgreSQL or Redis:
 *   npm run openapi:export [outFile]  (builds first; the Swagger plugin needs the Nest compiler)        (default: openapi/openapi.json)
 * Generated TypeScript / Dart clients are built from this file.
 */
process.env.SKIP_DB_CONNECT = 'true';
process.env.ENABLE_OUTBOX_RELAY = 'false';
process.env.ENABLE_WORKERS = 'false';
process.env.LOG_LEVEL = 'silent';
process.env.NODE_ENV = process.env.NODE_ENV ?? 'development';

import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildOpenApi } from './bootstrap';
import { loadConfig } from './config/app.config';

async function main(): Promise<void> {
  const out = resolve(process.argv[2] ?? 'openapi/openapi.json');
  const cfg = loadConfig();
  const { AppModule } = await import('./app.module');
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  app.setGlobalPrefix(cfg.API_PREFIX);
  const doc = buildOpenApi(app);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(doc, null, 2)}\n`);
  console.log(`wrote ${out} (${Object.keys(doc.paths).length} paths)`);
  await app.close();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
