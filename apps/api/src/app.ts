import 'reflect-metadata';
import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  Param,
  Query,
  Req,
  Res,
  Inject,
  Module,
  Global,
  HttpCode,
  Catch,
  ExceptionFilter,
  ArgumentsHost,
  HttpException,
  CallHandler,
  ExecutionContext,
  NestInterceptor,
  Injectable,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Request, Response, json } from 'express';
import { randomUUID } from 'node:crypto';
import { map } from 'rxjs/operators';
import { lastValueFrom, of } from 'rxjs';
import { RedisExperiments } from './redis-experiments';
import { Database, DomainError, fail } from './db';
import { Identity, publicProfile } from './identity';
import { Catalog } from './catalog';
import { Booking, Outcome } from './booking';
import { Recovery } from './recovery';
import { Policy } from './policy';
import { PolicyRepository } from './policy-repository';
export type HttpRequest = Request & { requestId: string };
@Controller('api/v1/policies')
class PolicyController {
  constructor(
    @Inject(Identity) private identity: Identity,
    @Inject(Policy) private policy: Policy,
    @Inject(PolicyRepository) private repository: PolicyRepository,
  ) {}
  @Post('questions') @HttpCode(200) async question(@Req() req: Request, @Body() body: unknown) {
    const buyer = await this.identity.require(req, 'BUYER');
    await this.identity.validateMutation(req);
    return this.policy.answer(buyer.id, body);
  }
  @Get(':revision/:chunk') citation(
    @Param('revision') revision: string,
    @Param('chunk') chunk: string,
  ) {
    return this.repository.readCitation(revision, chunk);
  }
}
function send(res: Response, result: Outcome) {
  if (result.replayed) res.setHeader('Idempotency-Replayed', 'true');
  return res.status(result.status).json(result.body);
}
function key(req: Request) {
  const k = req.headers['idempotency-key'];
  if (typeof k !== 'string' || !/^[\x20-\x7e]{16,128}$/.test(k))
    fail(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Use a 16–128 character Idempotency-Key.');
  return k;
}
@Controller('api/v1/auth')
class AuthController {
  constructor(@Inject(Identity) private identity: Identity) {}
  @Get('csrf') csrf(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.identity.csrf(req, res);
  }
  @Post('login') @HttpCode(200) login(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    return this.identity.login(req, res, body);
  }
  @Post('logout') @HttpCode(204) async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.identity.logout(req, res);
  }
  @Get('me') async me(@Req() req: Request) {
    return { user: publicProfile(await this.identity.require(req)) };
  }
}
@Controller('api/v1/me')
class ProfileController {
  constructor(@Inject(Identity) private identity: Identity) {}
  @Get('profile') async get(@Req() req: Request) {
    return { profile: publicProfile(await this.identity.require(req)) };
  }
  @Put('profile') async put(@Req() req: Request, @Body() body: unknown) {
    const u = await this.identity.require(req);
    await this.identity.validateMutation(req);
    return { profile: await this.identity.updateProfile(u.id, body) };
  }
}
@Controller('api/v1')
class CatalogController {
  constructor(@Inject(Catalog) private catalog: Catalog) {}
  @Get('events') events(@Query() q: Record<string, any>) {
    return this.catalog.events(q);
  }
  @Get('promotions') promotions() {
    return this.catalog.promotions();
  }
  @Get('events/:id') event(@Param('id') id: string) {
    return this.catalog.event(id);
  }
  @Get('performances/:id/map') map(@Param('id') id: string) {
    return this.catalog.map(id);
  }
  @Get('performances/:id/availability') availability(@Param('id') id: string) {
    return this.catalog.availability(id);
  }
}
@Controller('api/v1')
class BookingController {
  constructor(
    @Inject(Identity) private identity: Identity,
    @Inject(Booking) private booking: Booking,
    @Inject(RedisExperiments) private experiments: RedisExperiments,
  ) {}
  @Post('holds') async create(
    @Req() req: HttpRequest,
    @Res() res: Response,
    @Body() body: unknown,
  ) {
    const u = await this.identity.require(req, 'BUYER');
    await this.identity.validateMutation(req);
    key(req);
    res.setHeader('X-Rate-Limit', await this.experiments.limit(u.id));
    return send(res, await this.booking.create(u.id, key(req), body, req.requestId));
  }
  @Get('holds/:id') async hold(@Req() req: Request, @Param('id') id: string) {
    const u = await this.identity.require(req, 'BUYER');
    return this.booking.getHold(u.id, id);
  }
  @Post('holds/:id/release') async release(
    @Req() req: HttpRequest,
    @Res() res: Response,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const u = await this.identity.require(req, 'BUYER');
    await this.identity.validateMutation(req);
    return send(res, await this.booking.release(u.id, id, key(req), body, req.requestId));
  }
  @Post('holds/:id/checkout') async checkout(
    @Req() req: HttpRequest,
    @Res() res: Response,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const u = await this.identity.require(req, 'BUYER');
    await this.identity.validateMutation(req);
    return send(res, await this.booking.checkout(u.id, id, key(req), body, req.requestId));
  }
  @Get('bookings') async bookings(@Req() req: Request, @Query() q: Record<string, any>) {
    const u = await this.identity.require(req, 'BUYER');
    return this.booking.listBookings(u.id, q);
  }
  @Get('bookings/:id') async getBooking(@Req() req: Request, @Param('id') id: string) {
    const u = await this.identity.require(req, 'BUYER');
    return this.booking.getBooking(u.id, id);
  }
}
@Controller('api/v1/admin')
class AdminController {
  constructor(
    @Inject(Identity) private identity: Identity,
    @Inject(Catalog) private catalog: Catalog,
    @Inject(Recovery) private recovery: Recovery,
  ) {}
  private async admin(req: Request, mutate = false) {
    const u = await this.identity.require(req, 'ADMIN');
    if (mutate) await this.identity.validateMutation(req);
    return u;
  }
  @Get('events') async events(@Req() req: Request, @Query() q: Record<string, any>) {
    await this.admin(req);
    return this.catalog.events(q, true);
  }
  @Get('venues') async venues(@Req() req: Request, @Query() q: Record<string, any>) {
    await this.admin(req);
    return this.catalog.venues(q);
  }
  @Get('events/:id') async adminEvent(@Req() req: Request, @Param('id') id: string) {
    await this.admin(req);
    return this.catalog.adminRecord('events', id);
  }
  @Get('venues/:id') async adminVenue(@Req() req: Request, @Param('id') id: string) {
    await this.admin(req);
    return this.catalog.adminRecord('venues', id);
  }
  @Post('venues') async createVenue(@Req() req: Request, @Body() body: unknown) {
    const u = await this.admin(req, true);
    return this.catalog.saveVenue(u.id, null, body);
  }
  @Put('venues/:id') async updateVenue(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const u = await this.admin(req, true);
    return this.catalog.saveVenue(u.id, id, body);
  }
  @Put('events/:id') async updateEvent(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    await this.admin(req, true);
    return this.catalog.updateEvent(id, body);
  }
  @Put('events/:id/promotion') async promotion(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    await this.admin(req, true);
    return this.catalog.promote(id, body);
  }
  @Get('events/:id/bookings') async eventBookings(
    @Req() req: Request,
    @Param('id') id: string,
    @Query() q: Record<string, any>,
  ) {
    await this.admin(req);
    return this.catalog.eventBookings(id, q);
  }
  @Get('events/:id/performances') async configurations(
    @Req() req: Request,
    @Param('id') id: string,
  ) {
    await this.admin(req);
    return this.catalog.configurations(id);
  }
  @Post('events') async createEvent(@Req() req: Request, @Body() body: unknown) {
    const u = await this.admin(req, true);
    return this.catalog.createEvent(u.id, body);
  }
  @Post('events/:id/performances') async createPerformance(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const u = await this.admin(req, true);
    return this.catalog.configure(u.id, id, null, body);
  }
  @Put('performances/:id/configuration') async configure(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const u = await this.admin(req, true);
    return this.catalog.configure(u.id, null, id, body);
  }
  @Post('performances/:id/publish') @HttpCode(200) async publish(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    await this.admin(req, true);
    return this.catalog.publish(id, body);
  }
  @Get('operations') async operations(@Req() req: Request) {
    await this.admin(req);
    return this.recovery.operations();
  }
}
@Controller('api/v1/health')
class HealthController {
  constructor(@Inject(Database) private db: Database) {}
  @Get('live') live() {
    return { status: 'live' };
  }
  @Get('ready') async ready() {
    try {
      await this.db.query('SELECT 1 FROM holds LIMIT 0');
      const n = (
        await this.db.query(
          "SELECT count(*)::int AS n FROM pgmigrations WHERE name='1761300000000_event_studio'",
        )
      ).rows[0].n;
      if (n < 1) throw new Error('MIGRATIONS_PENDING');
      return { status: 'ready' };
    } catch {
      fail(503, 'DEPENDENCY_UNAVAILABLE', 'Database or migration is unavailable.');
    }
  }
}
@Catch()
class Errors implements ExceptionFilter {
  catch(error: any, host: ArgumentsHost) {
    const http = host.switchToHttp(),
      req = http.getRequest<HttpRequest>(),
      res = http.getResponse<Response>();
    let status = 500,
      code = 'INTERNAL_ERROR',
      message = 'The request could not be completed.',
      details;
    if (error instanceof DomainError) {
      status = error.status;
      code = error.code;
      message = error.message;
      details = error.details;
    } else if (error instanceof HttpException) {
      status = error.getStatus();
      code = status === 404 ? 'NOT_FOUND' : 'INVALID_REQUEST';
      message = status === 404 ? 'Resource not found.' : 'The request is invalid.';
    } else if (error.type === 'entity.too.large') {
      status = 413;
      code = 'INVALID_REQUEST';
      message = 'Request body is too large.';
    } else if (error.type === 'entity.parse.failed') {
      status = 400;
      code = 'INVALID_REQUEST';
      message = 'Invalid JSON body.';
    } else if (
      ['ECONNREFUSED', 'ECONNRESET', '57P01', '53300'].includes(error.code) ||
      [
        'timeout exceeded when trying to connect',
        'Connection terminated due to connection timeout',
      ].includes(error.message)
    ) {
      status = 503;
      code = 'DEPENDENCY_UNAVAILABLE';
      message = 'The database is unavailable.';
    }
    if (status >= 500)
      console.error(
        JSON.stringify({
          request_id: req.requestId,
          code,
          db_code: typeof error.code === 'string' ? error.code : undefined,
          constraint: error.constraint,
        }),
      );
    if (status === 503) res.setHeader('Retry-After', '1');
    if (status === 429) res.setHeader('Retry-After', String(details?.retry_after_seconds ?? 1));
    res.status(status).json({
      request_id: req.requestId,
      error: { code, message, retryable: status === 503, ...(details ? { details } : {}) },
    });
  }
}
@Injectable()
class Envelope implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    return next.handle().pipe(
      map((body) =>
        body === undefined
          ? undefined
          : {
              ...body,
              request_id:
                body.request_id ?? context.switchToHttp().getRequest<HttpRequest>().requestId,
            },
      ),
    );
  }
}
@Injectable()
class CatalogCache implements NestInterceptor {
  constructor(@Inject(RedisExperiments) private experiments: RedisExperiments) {}
  async intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    if (
      req.method === 'GET' &&
      req.originalUrl.length <= 2048 &&
      /^\/api\/v1\/(events(?:\/[0-9a-f-]+)?|promotions|performances\/[0-9a-f-]+\/map)$/.test(
        req.path,
      )
    ) {
      return of(
        await this.experiments.catalog(
          req.originalUrl,
          () => lastValueFrom(next.handle()),
          (status) => res.setHeader('X-Catalog-Cache', status),
        ),
      );
    }
    const body = await lastValueFrom(next.handle());
    if (['POST', 'PUT'].includes(req.method) && req.path.startsWith('/api/v1/admin/'))
      await this.experiments.invalidate();
    return of(body);
  }
}
@Global()
@Module({ providers: [Database, RedisExperiments], exports: [Database, RedisExperiments] })
class DatabaseModule {}
@Module({
  providers: [Identity],
  controllers: [AuthController, ProfileController],
  exports: [Identity],
})
class IdentityModule {}
@Module({ providers: [Catalog], controllers: [CatalogController], exports: [Catalog] })
class CatalogModule {}
@Module({
  imports: [IdentityModule, CatalogModule],
  providers: [Booking, Recovery],
  controllers: [BookingController, AdminController],
  exports: [Booking, Recovery],
})
class BookingModule {}
@Module({
  imports: [IdentityModule],
  providers: [PolicyRepository, Policy],
  controllers: [PolicyController],
})
class PolicyModule {}
@Module({
  imports: [DatabaseModule, IdentityModule, CatalogModule, BookingModule, PolicyModule],
  controllers: [HealthController],
})
export class AppModule {}
export async function createApp() {
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn'], bodyParser: false });
  app.use((req: HttpRequest, res: Response, next: () => void) => {
    req.requestId = randomUUID();
    res.setHeader('X-Request-Id', req.requestId);
    if (process.env.API_INSTANCE_ID) res.setHeader('X-API-Instance', process.env.API_INSTANCE_ID);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });
  const buyerJson = json({ limit: '64kb' }),
    adminJson = json({ limit: '1mb' });
  app.use((req: Request, res: Response, next: () => void) =>
    (req.path.startsWith('/api/v1/admin/') ? adminJson : buyerJson)(req, res, next),
  );
  app.useGlobalFilters(new Errors());
  app.useGlobalInterceptors(new Envelope(), new CatalogCache(app.get(RedisExperiments)));
  app.enableShutdownHooks();
  await app.init();
  return app;
}
