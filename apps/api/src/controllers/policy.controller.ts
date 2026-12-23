import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Identity } from '../identity';
import { Policy } from '../policy';
import { PolicyRepository } from '../policy-repository';

@Controller('api/v1/policies')
export class PolicyController {
  constructor(
    @Inject(Identity) private identity: Identity,
    @Inject(Policy) private policy: Policy,
    @Inject(PolicyRepository) private repository: PolicyRepository,
  ) {}

  @Get('scopes')
  scopes() {
    return this.repository.listScopes();
  }

  @Post('questions')
  @HttpCode(200)
  async question(@Req() req: Request, @Body() body: unknown) {
    const buyer = await this.identity.requireMutation(req, 'BUYER');
    return this.policy.answer(buyer.id, body);
  }

  @Get(':revision/:chunk')
  citation(@Param('revision') revision: string, @Param('chunk') chunk: string) {
    return this.repository.readCitation(revision, chunk);
  }
}
