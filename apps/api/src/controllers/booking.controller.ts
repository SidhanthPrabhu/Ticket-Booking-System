import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Booking, Outcome } from '../booking';
import { Concierge } from '../concierge';
import { fail } from '../db';
import { Identity } from '../identity';
import { RedisExperiments } from '../redis-experiments';
import { RequestBudgets } from '../request-budgets';
import type { HttpRequest } from '../http';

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

@Controller('api/v1/concierge')
export class ConciergeController {
  constructor(
    @Inject(Identity) private identity: Identity,
    @Inject(Concierge) private concierge: Concierge,
    @Inject(Booking) private booking: Booking,
    @Inject(RequestBudgets) private budgets: RequestBudgets,
  ) {}

  @Get('filters')
  async filters(@Req() req: Request) {
    await this.identity.require(req, 'BUYER');
    return this.concierge.filters();
  }

  @Post('options')
  @HttpCode(200)
  async options(@Req() req: Request, @Body() body: unknown) {
    const buyer = await this.identity.require(req, 'BUYER');
    await this.identity.validateMutation(req);
    await this.budgets.conciergeOptions(buyer.id);
    return this.concierge.options(buyer.session_id, body);
  }

  @Post('holds')
  async hold(@Req() req: HttpRequest, @Res() res: Response, @Body() body: unknown) {
    const buyer = await this.identity.require(req, 'BUYER');
    await this.identity.validateMutation(req);
    const { request, approval } = this.concierge.approved(buyer.session_id, body);
    return send(
      res,
      await this.booking.create(buyer.id, key(req), request, req.requestId, {
        actor: buyer.session_id,
        proof: req.headers['x-human-verification'],
        approval,
      }),
    );
  }
}

@Controller('api/v1')
export class BookingController {
  constructor(
    @Inject(Identity) private identity: Identity,
    @Inject(Booking) private booking: Booking,
    @Inject(RedisExperiments) private experiments: RedisExperiments,
  ) {}

  @Post('holds')
  async create(@Req() req: HttpRequest, @Res() res: Response, @Body() body: unknown) {
    const u = await this.identity.require(req, 'BUYER');
    await this.identity.validateMutation(req);
    const requestKey = key(req);
    res.setHeader('X-Rate-Limit', await this.experiments.limit(u.id));
    return send(
      res,
      await this.booking.create(u.id, requestKey, body, req.requestId, {
        actor: u.session_id,
        proof: req.headers['x-human-verification'],
      }),
    );
  }

  @Get('holds/:id')
  async hold(@Req() req: Request, @Param('id') id: string) {
    const u = await this.identity.require(req, 'BUYER');
    return this.booking.getHold(u.id, id);
  }

  @Post('holds/:id/release')
  async release(
    @Req() req: HttpRequest,
    @Res() res: Response,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const u = await this.identity.require(req, 'BUYER');
    await this.identity.validateMutation(req);
    return send(res, await this.booking.release(u.id, id, key(req), body, req.requestId));
  }

  @Post('holds/:id/checkout')
  async checkout(
    @Req() req: HttpRequest,
    @Res() res: Response,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const u = await this.identity.require(req, 'BUYER');
    await this.identity.validateMutation(req);
    return send(res, await this.booking.checkout(u.id, id, key(req), body, req.requestId));
  }

  @Get('bookings')
  async bookings(@Req() req: Request, @Query() q: Record<string, any>) {
    const u = await this.identity.require(req, 'BUYER');
    return this.booking.listBookings(u.id, q);
  }

  @Get('bookings/:id')
  async getBooking(@Req() req: Request, @Param('id') id: string) {
    const u = await this.identity.require(req, 'BUYER');
    return this.booking.getBooking(u.id, id);
  }
}
