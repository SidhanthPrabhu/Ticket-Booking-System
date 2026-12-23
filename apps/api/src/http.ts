import {
  ArgumentsHost,
  CallHandler,
  Catch,
  ExceptionFilter,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { lastValueFrom, of } from 'rxjs';
import { map } from 'rxjs/operators';
import { DomainError } from './db';
import { RedisExperiments } from './redis-experiments';
import { RequestBudgets } from './request-budgets';
import { Telemetry } from './telemetry';
import { CatalogController } from './controllers/catalog.controller';
import { ConciergeController } from './controllers/booking.controller';

export type HttpRequest = Request & { requestId: string; startedAt?: number };

@Catch()
export class Errors implements ExceptionFilter {
  constructor(private readonly telemetry?: Telemetry) {}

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
    } else if (error?.type === 'entity.too.large') {
      status = 413;
      code = 'INVALID_REQUEST';
      message = 'Request body is too large.';
    } else if (error?.type === 'entity.parse.failed') {
      status = 400;
      code = 'INVALID_REQUEST';
      message = 'Invalid JSON body.';
    } else if (
      ['ECONNREFUSED', 'ECONNRESET', '57P01', '53300'].includes(error?.code) ||
      [
        'timeout exceeded when trying to connect',
        'Connection terminated due to connection timeout',
      ].includes(error?.message)
    ) {
      status = 503;
      code = 'DEPENDENCY_UNAVAILABLE';
      message = 'The database is unavailable.';
    }
    this.telemetry?.recordHttp(status);
    if (status >= 500)
      console.error(
        JSON.stringify({
          request_id: req.requestId,
          code,
          db_code: typeof error?.code === 'string' ? error.code : undefined,
          constraint: typeof error?.constraint === 'string' ? error.constraint : undefined,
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
export class Envelope implements NestInterceptor {
  constructor(private readonly telemetry?: Telemetry) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest<HttpRequest>();
    const res = context.switchToHttp().getResponse<Response>();
    return next.handle().pipe(
      map((body) => {
        this.telemetry?.recordHttp(res.statusCode || 200);
        if (process.env.STRUCTURED_LOGS === 'true') {
          console.info(
            JSON.stringify({
              level: 'info',
              request_id: req.requestId,
              method: req.method,
              path: req.path,
              status: res.statusCode || 200,
              duration_ms: req.startedAt ? Date.now() - req.startedAt : undefined,
            }),
          );
        }
        if (res.headersSent || body === res) return undefined;
        return body === undefined
          ? undefined
          : {
              ...body,
              request_id: body.request_id ?? req.requestId,
            };
      }),
    );
  }
}

@Injectable()
export class CatalogTraffic implements NestInterceptor {
  constructor(
    private experiments: RedisExperiments,
    private budgets: RequestBudgets,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    if (req.method === 'GET' || req.method === 'HEAD') {
      const controller = context.getClass();
      const handler = context.getHandler().name;
      const route =
        controller === ConciergeController && handler === 'filters'
          ? 'conciergeFilters'
          : controller === CatalogController && handler;
      if (route) await this.budgets.catalog(route);
    }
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
          (status) => {
            if (status !== 'disabled') res.setHeader('X-Catalog-Cache', status);
          },
        ),
      );
    }
    const body = await lastValueFrom(next.handle());
    if (['POST', 'PUT'].includes(req.method) && req.path.startsWith('/api/v1/admin/'))
      await this.experiments.invalidate();
    return of(body);
  }
}
