import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { clientIp } from '../../../common/context/correlation-id.middleware';
import { Public } from '../../../common/auth/auth.decorators';
import { RateLimit } from '../../../common/rate-limit/rate-limit.guard';
import { AuthService } from '../application/auth.service';
import { OtpService } from '../application/otp.service';
import { ClientInfo, SessionService } from '../application/session.service';
import { GuestLoginDto, OAuthLoginDto, OtpRequestDto, OtpVerifyDto, RefreshDto, SocialLoginDto } from './dto/auth.dto';

const client = (req: Request): ClientInfo => ({ ip: clientIp(req), userAgent: req.header('user-agent') });

@ApiTags('identity')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
  ) {}

  /** Send a login OTP by SMS. Stricter limits per phone and per IP to block OTP abuse. */
  @Public()
  @Post('otp/request')
  @HttpCode(200)
  @RateLimit(
    { name: 'otp-request-min', limit: 1, windowSeconds: 30, by: ['phone'], failClosed: true },
    { name: 'otp-request-hour', limit: 5, windowSeconds: 3600, by: ['phone'], failClosed: true },
    { name: 'otp-request-ip', limit: 20, windowSeconds: 3600, by: ['ip'], failClosed: true },
  )
  requestOtp(@Body() dto: OtpRequestDto, @Req() req: Request) {
    return this.otp.request(dto.phone, clientIp(req));
  }

  @Public()
  @Post('otp/verify')
  @HttpCode(200)
  @RateLimit(
    { name: 'otp-verify-phone', limit: 10, windowSeconds: 600, by: ['phone'], failClosed: true },
    { name: 'otp-verify-ip', limit: 30, windowSeconds: 600, by: ['ip'], failClosed: true },
  )
  verifyOtp(@Body() dto: OtpVerifyDto, @Req() req: Request) {
    return this.auth.loginWithOtp(dto.phone, dto.code, client(req), dto.country);
  }

  /** Guest checkout: a throwaway customer account, no phone verification. */
  @Public()
  @Post('guest')
  @HttpCode(200)
  @RateLimit({ name: 'guest-ip', limit: 20, windowSeconds: 3600, by: ['ip'], failClosed: true })
  guest(@Body() dto: GuestLoginDto, @Req() req: Request) {
    return this.auth.loginAsGuest(dto.name, dto.email, client(req));
  }

  @Public()
  @Post('oauth/google')
  @HttpCode(200)
  @RateLimit({ name: 'oauth-ip', limit: 30, windowSeconds: 600, by: ['ip'] })
  google(@Body() dto: OAuthLoginDto, @Req() req: Request) {
    return this.auth.loginWithOAuth('google', dto.idToken, client(req), dto.nonce, dto.country);
  }

  @Public()
  @Post('oauth/apple')
  @HttpCode(200)
  @RateLimit({ name: 'oauth-ip', limit: 30, windowSeconds: 600, by: ['ip'] })
  apple(@Body() dto: OAuthLoginDto, @Req() req: Request) {
    return this.auth.loginWithOAuth('apple', dto.idToken, client(req), dto.nonce, dto.country);
  }

  /** K21: social sign-in with a mandatory nonce. Same exchange as oauth/*, but an unbound token is refused. */
  @Public()
  @Post('social/google')
  @HttpCode(200)
  @RateLimit({ name: 'oauth-ip', limit: 30, windowSeconds: 600, by: ['ip'] })
  socialGoogle(@Body() dto: SocialLoginDto, @Req() req: Request) {
    return this.auth.loginWithOAuth('google', dto.idToken, client(req), dto.nonce, dto.country);
  }

  @Public()
  @Post('social/apple')
  @HttpCode(200)
  @RateLimit({ name: 'oauth-ip', limit: 30, windowSeconds: 600, by: ['ip'] })
  socialApple(@Body() dto: SocialLoginDto, @Req() req: Request) {
    return this.auth.loginWithOAuth('apple', dto.idToken, client(req), dto.nonce, dto.country);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  @RateLimit({ name: 'refresh-ip', limit: 60, windowSeconds: 600, by: ['ip'] })
  refresh(@Body() dto: RefreshDto, @Req() req: Request) {
    return this.sessions.refresh(dto.refreshToken, client(req));
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Body() dto: RefreshDto): Promise<void> {
    await this.sessions.logout(dto.refreshToken);
  }
}
