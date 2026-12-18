import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import dotenv from 'dotenv';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { AppModule } from './app.module';
import { ApiExceptionFilter } from './http-errors';

const envPath = [
  resolve(process.cwd(), '.env'),
  resolve(process.cwd(), '../../.env'),
  resolve(__dirname, '../../.env'),
  resolve(__dirname, '../../../.env'),
  resolve(__dirname, '../../../../.env'),
].find(existsSync);
if (envPath) dotenv.config({ path: envPath });

z.object({
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().url().default('redis://localhost:6379'),
  SMTP_URL: z.preprocess((value) => value === '' ? undefined : value, z.string().url().optional()),
  EXPO_ACCESS_TOKEN: z.string().optional(),
  GOOGLE_APPLICATION_CREDENTIALS: z.string().optional(),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  SUPER_ADMIN_EMAILS: z.string().optional(),
  FREE_PLAN_LIMITS_ENABLED: z.enum(['true', 'false']).default('false'),
  PORT: z.coerce.number().int().positive().default(3000),
  WEB_ORIGIN: z.string().url().default('http://localhost:5173'),
  CORS_ORIGINS: z.string().optional(),
}).parse(process.env);

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.getHttpAdapter().getInstance().set('trust proxy', 1);
  app.use(helmet());
  const allowedOrigins = new Set((process.env.CORS_ORIGINS ?? process.env.WEB_ORIGIN ?? 'http://localhost:5173').split(',').map((origin) => origin.trim()).filter(Boolean));
  app.enableCors({ origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin)), credentials: true });
  app.use(rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false }));
  app.use(['/api/auth/login', '/api/auth/register-organization', '/api/auth/forgot-password', '/api/auth/reset-password', '/api/auth/phone-code', '/api/auth/phone-verify', '/api/invitations/phone-code', '/api/invitations/verify-phone-code', '/api/invitations/accept-phone'], rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false }));
  app.useGlobalFilters(new ApiExceptionFilter());
  app.setGlobalPrefix('api');
  await app.listen(Number(process.env.PORT ?? 3000));
}
void bootstrap();
