import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { CurrentPlatformAdmin } from '../../../../common/decorators/current-platform-admin.decorator';
import { PlatformJwtAuthGuard } from '../../../../common/guards/platform-jwt-auth.guard';
import { PlatformPermissionsGuard } from '../../../../common/guards/platform-permissions.guard';
import type { PlatformAdminActor } from '../platform-admin.types';
import {
  attachPlatformRefreshCookie,
  clearPlatformRefreshCookie,
  readPlatformRefreshCookie,
  type PlatformAuthRequestLike,
} from './platform-auth-context';
import {
  AcceptPlatformInvitationDto,
  PlatformSignInDto,
  ResendPlatformOtpDto,
  VerifyPlatformOtpDto,
} from './platform-auth.dto';
import {
  PlatformAuthService,
  type PlatformAuthResult,
} from './platform-auth.service';
import type { CookieResponse } from '../../auth/auth-context';

@Controller('admin/auth')
export class PlatformAuthController {
  constructor(private readonly auth: PlatformAuthService) {}

  private respond(res: CookieResponse, result: PlatformAuthResult) {
    attachPlatformRefreshCookie(
      res,
      result.refreshToken,
      result.refreshTokenExpiresAt,
    );
    return { data: result.payload };
  }

  @Post('sign-in')
  @HttpCode(200)
  async signIn(
    @Body() dto: PlatformSignInDto,
    @Req() request: PlatformAuthRequestLike,
  ) {
    return { data: await this.auth.signIn(dto, request) };
  }

  @Post('verify-otp')
  @HttpCode(200)
  async verifyOtp(
    @Body() dto: VerifyPlatformOtpDto,
    @Req() request: PlatformAuthRequestLike,
    @Res({ passthrough: true }) res: CookieResponse,
  ) {
    return this.respond(res, await this.auth.verifyOtp(dto, request));
  }

  @Post('resend-otp')
  @HttpCode(200)
  async resendOtp(
    @Body() dto: ResendPlatformOtpDto,
    @Req() request: PlatformAuthRequestLike,
  ) {
    return { data: await this.auth.resendOtp(dto, request) };
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() request: PlatformAuthRequestLike,
    @Res({ passthrough: true }) res: CookieResponse,
  ) {
    return this.respond(
      res,
      await this.auth.refresh(request, readPlatformRefreshCookie(request)),
    );
  }

  @Post('sign-out')
  @HttpCode(200)
  async signOut(
    @Req() request: PlatformAuthRequestLike,
    @Res({ passthrough: true }) res: CookieResponse,
  ) {
    const result = await this.auth.signOut(
      request,
      readPlatformRefreshCookie(request),
    );
    clearPlatformRefreshCookie(res);
    return { data: result };
  }

  @Post('accept-invitation')
  @HttpCode(200)
  async acceptInvitation(
    @Body() dto: AcceptPlatformInvitationDto,
    @Req() request: PlatformAuthRequestLike,
    @Res({ passthrough: true }) res: CookieResponse,
  ) {
    return this.respond(res, await this.auth.acceptInvitation(dto, request));
  }

  @Get('me')
  @UseGuards(PlatformJwtAuthGuard, PlatformPermissionsGuard)
  async me(@CurrentPlatformAdmin() admin: PlatformAdminActor) {
    return this.auth.me(admin.userId);
  }
}
