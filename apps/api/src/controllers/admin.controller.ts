import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { Catalog } from '../catalog';
import { Database } from '../db';
import { ForecastService } from '../forecast';
import { HumanVerification } from '../human-verification';
import { Identity } from '../identity';
import { Recovery } from '../recovery';
import { RequestBudgets } from '../request-budgets';
import { Telemetry } from '../telemetry';

@Controller('api/v1/admin')
export class AdminController {
  constructor(
    @Inject(Identity) private identity: Identity,
    @Inject(Catalog) private catalog: Catalog,
    @Inject(Recovery) private recovery: Recovery,
    @Inject(ForecastService) private forecast: ForecastService,
    @Inject(Telemetry) private telemetry: Telemetry,
    @Inject(Database) private db: Database,
    @Inject(RequestBudgets) private budgets: RequestBudgets,
    @Inject(HumanVerification) private verification: HumanVerification,
  ) {}

  private async admin(req: Request, mutate = false) {
    const u = await this.identity.require(req, 'ADMIN');
    if (mutate) await this.identity.validateMutation(req);
    return u;
  }

  @Get('events')
  async events(@Req() req: Request, @Query() q: Record<string, any>) {
    await this.admin(req);
    return this.catalog.events(q, true);
  }

  @Get('venues')
  async venues(@Req() req: Request, @Query() q: Record<string, any>) {
    await this.admin(req);
    return this.catalog.venues(q);
  }

  @Get('events/:id')
  async adminEvent(@Req() req: Request, @Param('id') id: string) {
    await this.admin(req);
    return this.catalog.adminRecord('events', id);
  }

  @Get('venues/:id')
  async adminVenue(@Req() req: Request, @Param('id') id: string) {
    await this.admin(req);
    return this.catalog.adminRecord('venues', id);
  }

  @Post('venues')
  async createVenue(@Req() req: Request, @Body() body: unknown) {
    const u = await this.admin(req, true);
    return this.catalog.saveVenue(u.id, null, body);
  }

  @Put('venues/:id')
  async updateVenue(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const u = await this.admin(req, true);
    return this.catalog.saveVenue(u.id, id, body);
  }

  @Put('events/:id')
  async updateEvent(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    await this.admin(req, true);
    return this.catalog.updateEvent(id, body);
  }

  @Put('events/:id/promotion')
  async promotion(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    await this.admin(req, true);
    return this.catalog.promote(id, body);
  }

  @Get('events/:id/bookings')
  async eventBookings(
    @Req() req: Request,
    @Param('id') id: string,
    @Query() q: Record<string, any>,
  ) {
    await this.admin(req);
    return this.catalog.eventBookings(id, q);
  }

  @Get('events/:id/performances')
  async configurations(@Req() req: Request, @Param('id') id: string) {
    await this.admin(req);
    return this.catalog.configurations(id);
  }

  @Post('events')
  async createEvent(@Req() req: Request, @Body() body: unknown) {
    const u = await this.admin(req, true);
    return this.catalog.createEvent(u.id, body);
  }

  @Post('events/:id/performances')
  async createPerformance(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const u = await this.admin(req, true);
    return this.catalog.configure(u.id, id, null, body);
  }

  @Put('performances/:id/configuration')
  async configure(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    const u = await this.admin(req, true);
    return this.catalog.configure(u.id, null, id, body);
  }

  @Post('performances/:id/publish')
  @HttpCode(200)
  async publish(@Req() req: Request, @Param('id') id: string, @Body() body: unknown) {
    await this.admin(req, true);
    return this.catalog.publish(id, body);
  }

  @Get('forecasts')
  async forecasts(@Req() req: Request) {
    await this.admin(req);
    return this.forecast.report();
  }

  @Post('forecasts/simulate')
  @HttpCode(200)
  async simulateForecast(@Req() req: Request, @Body() body: unknown) {
    await this.admin(req, true);
    return this.forecast.simulate(body);
  }

  @Get('operations')
  async operations(@Req() req: Request) {
    await this.admin(req);
    const backlog = await this.recovery.operations();
    return {
      ...backlog,
      telemetry: {
        ...this.telemetry.snapshot(this.budgets.catalogMode, this.verification.mode),
        db_pool: {
          total: this.db.pool.totalCount,
          idle: this.db.pool.idleCount,
          waiting: this.db.pool.waitingCount,
        },
      },
    };
  }
}
