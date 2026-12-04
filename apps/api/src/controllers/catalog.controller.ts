import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { Catalog } from '../catalog';

@Controller('api/v1')
export class CatalogController {
  constructor(@Inject(Catalog) private catalog: Catalog) {}

  @Get('events')
  events(@Query() q: Record<string, any>) {
    return this.catalog.events(q);
  }

  @Get('promotions')
  promotions() {
    return this.catalog.promotions();
  }

  @Get('events/:id')
  event(@Param('id') id: string) {
    return this.catalog.event(id);
  }

  @Get('performances/:id/map')
  map(@Param('id') id: string) {
    return this.catalog.map(id);
  }

  @Get('performances/:id/availability')
  availability(@Param('id') id: string) {
    return this.catalog.availability(id);
  }
}
