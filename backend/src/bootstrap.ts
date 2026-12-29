import 'reflect-metadata';
import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';
import { loadSecrets } from './config/secrets.loader';

/** Pulls secrets (Secrets Manager) into process.env before anything reads config. */
export async function prepareEnvironment(): Promise<void> {
  await loadSecrets();
}

/** Minimal security headers (helmet-equivalent for a JSON API). */
export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  next();
}

export function buildOpenApi(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('Raah API')
    .setDescription('Source of truth for the generated TypeScript and Dart clients.')
    .setVersion('1.0')
    .addBearerAuth()
    .addGlobalParameters({ name: 'x-correlation-id', in: 'header', required: false })
    .build();
  return SwaggerModule.createDocument(app, config);
}
