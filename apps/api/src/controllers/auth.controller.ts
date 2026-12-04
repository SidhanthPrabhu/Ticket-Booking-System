import { Body, Controller, Get, HttpCode, Inject, Post, Put, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Identity, publicProfile } from '../identity';

@Controller('api/v1/auth')
export class AuthController {
  constructor(@Inject(Identity) private identity: Identity) {}

  @Get('csrf')
  csrf(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.identity.csrf(req, res);
  }

  @Post('login')
  @HttpCode(200)
  login(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    return this.identity.login(req, res, body);
  }

  @Post('demo-buyer')
  @HttpCode(200)
  demoBuyer(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.identity.loginDemoBuyer(req, res);
  }

  @Post('verification/mock')
  @HttpCode(200)
  mockVerification(@Req() req: Request, @Body() body: unknown) {
    return this.identity.exchangeVerification(req, body, 'mock');
  }

  @Post('verification/turnstile')
  @HttpCode(200)
  turnstileVerification(@Req() req: Request, @Body() body: unknown) {
    return this.identity.exchangeVerification(req, body, 'turnstile');
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.identity.logout(req, res);
  }

  @Get('me')
  async me(@Req() req: Request) {
    return { user: publicProfile(await this.identity.require(req)) };
  }
}

@Controller('api/v1/me')
export class ProfileController {
  constructor(@Inject(Identity) private identity: Identity) {}

  @Get('profile')
  async get(@Req() req: Request) {
    return { profile: publicProfile(await this.identity.require(req)) };
  }

  @Put('profile')
  async put(@Req() req: Request, @Body() body: unknown) {
    const u = await this.identity.require(req);
    await this.identity.validateMutation(req);
    return { profile: await this.identity.updateProfile(u.id, body) };
  }
}
