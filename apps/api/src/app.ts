import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Request, Response, json } from 'express';
import { randomUUID } from 'node:crypto';
import { Booking } from './booking';
import { Catalog } from './catalog';
import { Concierge } from './concierge';
import { Database } from './db';
import { ForecastService } from './forecast';
import { HumanVerification } from './human-verification';
import { Identity } from './identity';
import { Policy } from './policy';
import { PolicyRepository } from './policy-repository';
import { Recovery } from './recovery';
import { RedisExperiments } from './redis-experiments';
import { RequestBudgets } from './request-budgets';
import { Telemetry } from './telemetry';
import { EmbeddedWorkerHost } from './worker-loop';
import { CatalogTraffic, Envelope, Errors, type HttpRequest } from './http';
import {
  ADMIN_BODY_LIMIT_BYTES,
  AUTH_BODY_LIMIT_BYTES,
  BUYER_BODY_LIMIT_BYTES,
  isStrictAuthBodyPath,
} from '../../../packages/contracts/src';
import { AdminController } from './controllers/admin.controller';
import { AuthController, ProfileController } from './controllers/auth.controller';
import { BookingController, ConciergeController } from './controllers/booking.controller';
import { CatalogController } from './controllers/catalog.controller';
import { HealthController } from './controllers/health.controller';
import { PolicyController } from './controllers/policy.controller';

export type { HttpRequest } from './http';

@Global()
@Module({
  providers: [Database, Telemetry, RedisExperiments, RequestBudgets, HumanVerification],
  exports: [Database, Telemetry, RedisExperiments, RequestBudgets, HumanVerification],
})
class DatabaseModule {}

@Module({
  providers: [Identity],
  controllers: [AuthController, ProfileController],
  exports: [Identity],
})
class IdentityModule {}

@Module({
  providers: [Catalog],
  controllers: [CatalogController],
  exports: [Catalog],
})
class CatalogModule {}

@Module({
  providers: [ForecastService],
  exports: [ForecastService],
})
class ForecastModule {}

@Module({
  imports: [IdentityModule, CatalogModule, ForecastModule],
  providers: [Booking, Recovery, Concierge],
  controllers: [BookingController, AdminController, ConciergeController],
  exports: [Booking, Recovery, Concierge],
})
class BookingModule {}

@Module({
  imports: [IdentityModule],
  providers: [PolicyRepository, Policy],
  controllers: [PolicyController],
  exports: [Policy],
})
class PolicyModule {}

@Module({
  imports: [
    DatabaseModule,
    IdentityModule,
    CatalogModule,
    ForecastModule,
    BookingModule,
    PolicyModule,
  ],
  providers: [EmbeddedWorkerHost],
  controllers: [HealthController],
})
export class AppModule {}

export async function createApp() {
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn'], bodyParser: false });
  app.getHttpAdapter().getInstance().disable('x-powered-by');
  app.use((req: HttpRequest, res: Response, next: () => void) => {
    req.requestId = randomUUID();
    req.startedAt = Date.now();
    res.setHeader('X-Request-Id', req.requestId);
    if (process.env.API_INSTANCE_ID) res.setHeader('X-API-Instance', process.env.API_INSTANCE_ID);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  const budgets = app.get(RequestBudgets);
  const telemetry = app.get(Telemetry);
  const buyerJson = json({ limit: BUYER_BODY_LIMIT_BYTES }),
    loginJson = json({ limit: AUTH_BODY_LIMIT_BYTES }),
    adminJson = json({ limit: ADMIN_BODY_LIMIT_BYTES });
  app.use((req: Request, res: Response, next: () => void) => {
    const apiSubPath = req.path.replace(/^\/api/i, '');
    if (req.method === 'POST' && isStrictAuthBodyPath(apiSubPath)) return loginJson(req, res, next);
    return (/^\/api\/v1\/admin\//i.test(req.path) ? adminJson : buyerJson)(req, res, next);
  });
  app.useGlobalFilters(new Errors(telemetry));
  app.useGlobalInterceptors(
    new Envelope(telemetry),
    new CatalogTraffic(app.get(RedisExperiments), budgets),
  );
  app.enableShutdownHooks();
  await app.init();
  return app;
}
