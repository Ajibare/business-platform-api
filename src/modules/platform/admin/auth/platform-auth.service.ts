import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import {
  PlatformAdminStatus,
  SessionScope,
  UserStatus,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import * as jwt from 'jsonwebtoken';
import { PrismaService } from '../../../../database/prisma.service';
import { EmailService } from '../../notifications/email.service';
import { RateLimitService } from '../../auth/rate-limit.service';
import { SessionService } from '../../auth/session.service';
import {
  GENERIC_LOGIN_ERROR,
  LOGIN_LOCK_MINUTES,
  LOGIN_MAX_FAILED_ATTEMPTS,
  PASSWORD_HASH_ROUNDS,
} from '../../auth/auth.constants';
import { describeRequest } from '../../auth/auth-context';
import { platformJwtSecret } from '../../../../common/guards/platform-jwt-auth.guard';
import {
  assessPassword,
  generateOpaqueToken,
  generateVerificationCode,
  hashSecret,
  maskEmail,
  normalizeEmail,
  safeEqual,
} from '../../auth/auth.utils';
import { PlatformAuditService } from '../platform-audit.service';
import {
  platformPermissionsFor,
  PLATFORM_ROLE_LABELS,
} from '../platform-permission-catalogue';
import type {
  PlatformAdminActor,
  PlatformTokenPayload,
} from '../platform-admin.types';
import {
  PLATFORM_ACCESS_TOKEN_TTL_SECONDS,
  PLATFORM_REFRESH_TOKEN_TTL_MS,
  PLATFORM_OTP_MAX_ATTEMPTS,
  PLATFORM_OTP_MAX_RESENDS,
  PLATFORM_OTP_RESEND_COOLDOWN_SECONDS,
  PLATFORM_OTP_TTL_MINUTES,
} from './platform-auth.constants';
import {
  AcceptPlatformInvitationDto,
  PlatformSignInDto,
  ResendPlatformOtpDto,
  VerifyPlatformOtpDto,
} from './platform-auth.dto';
import {
  assertPlatformOrigin,
  type PlatformAuthRequestLike,
} from './platform-auth-context';

const PLATFORM_SIGN_IN_LIMIT = { limit: 10, windowMs: 5 * 60 * 1000 };
const PLATFORM_OTP_LIMIT = { limit: 12, windowMs: 15 * 60 * 1000 };
const PLATFORM_INVITE_LIMIT = { limit: 6, windowMs: 15 * 60 * 1000 };

interface ActiveAdmin {
  id: string;
  userId: string;
  role: PlatformAdminActor['role'];
  status: PlatformAdminStatus;
  lastLoginAt: Date | null;
  user: {
    id: string;
    email: string | null;
    name: string | null;
    status: UserStatus;
  };
}

export interface PlatformAuthProfile {
  id: string;
  userId: string;
  email: string | null;
  name: string | null;
  role: PlatformAdminActor['role'];
  roleLabel: string;
  status: PlatformAdminStatus;
  permissions: string[];
  lastLoginAt: string | null;
}

export interface PlatformAuthSession {
  accessToken: string;
  tokenType: 'Bearer';
  expiresInSeconds: number;
  profile: PlatformAuthProfile;
}

export interface PlatformAuthResult {
  payload: PlatformAuthSession;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

@Injectable()
export class PlatformAuthService {
  private readonly logger = new Logger(PlatformAuthService.name);
  private dummyHashPromise: Promise<string> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly rateLimit: RateLimitService,
    private readonly email: EmailService,
    private readonly audit: PlatformAuditService,
  ) {}

  async signIn(
    dto: PlatformSignInDto,
    request: PlatformAuthRequestLike,
  ): Promise<{
    challengeToken: string;
    email: string;
    expiresInMinutes: number;
    resendAvailableInSeconds: number;
    remainingResends: number;
    devCode?: string;
  }> {
    assertPlatformOrigin(request);
    const email = normalizeEmail(dto.email);
    this.rateLimit.assertAllowed(
      `platform-signin:${this.clientKey(request)}`,
      PLATFORM_SIGN_IN_LIMIT.limit,
      PLATFORM_SIGN_IN_LIMIT.windowMs,
      'Too many platform sign-in attempts. Please wait a few minutes and try again.',
    );

    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { platformAdmin: true },
    });

    if (!user?.passwordHash || !user.platformAdmin) {
      await this.wastePasswordComparison(dto.password);
      throw this.invalidCredentials();
    }

    const now = new Date();
    if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
      throw this.accountLocked(user.lockedUntil, now);
    }

    const matches = await bcrypt.compare(dto.password, user.passwordHash);
    if (!matches) {
      const attempts = user.failedLoginAttempts + 1;
      const locked = attempts >= LOGIN_MAX_FAILED_ATTEMPTS;
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: attempts,
          lockedUntil: locked
            ? new Date(now.getTime() + LOGIN_LOCK_MINUTES * 60 * 1000)
            : null,
        },
      });
      if (locked) {
        throw this.accountLocked(
          new Date(now.getTime() + LOGIN_LOCK_MINUTES * 60 * 1000),
          now,
        );
      }
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: GENERIC_LOGIN_ERROR,
        details: { attemptsRemaining: LOGIN_MAX_FAILED_ATTEMPTS - attempts },
      });
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null },
    });

    if (
      user.status !== UserStatus.ACTIVE ||
      user.platformAdmin.status !== PlatformAdminStatus.ACTIVE
    ) {
      throw this.accountUnavailable(user.status, user.platformAdmin.status);
    }

    await this.prisma.platformAdminOtp.deleteMany({
      where: { platformAdminId: user.platformAdmin.id, consumedAt: null },
    });

    const challengeToken = generateOpaqueToken();
    const code = generateVerificationCode();
    await this.prisma.platformAdminOtp.create({
      data: {
        platformAdminId: user.platformAdmin.id,
        tokenHash: hashSecret(challengeToken),
        codeHash: hashSecret(code),
        expiresAt: new Date(
          now.getTime() + PLATFORM_OTP_TTL_MINUTES * 60 * 1000,
        ),
        lastSentAt: now,
      },
    });

    await this.sendOtpEmail(user.email, user.name, code);
    await this.audit.record({
      platformAdminId: user.platformAdmin.id,
      actorEmail: user.email,
      action: 'PLATFORM_ADMIN_OTP_SENT',
      entityType: 'PlatformAdmin',
      entityId: user.platformAdmin.id,
      ...describeRequest(request),
    });

    return {
      challengeToken,
      email: maskEmail(email),
      expiresInMinutes: PLATFORM_OTP_TTL_MINUTES,
      resendAvailableInSeconds: PLATFORM_OTP_RESEND_COOLDOWN_SECONDS,
      remainingResends: PLATFORM_OTP_MAX_RESENDS,
      ...(this.otpPreviewEnabled() ? { devCode: code } : {}),
    };
  }

  async verifyOtp(
    dto: VerifyPlatformOtpDto,
    request: PlatformAuthRequestLike,
  ): Promise<PlatformAuthResult> {
    assertPlatformOrigin(request);
    this.rateLimit.assertAllowed(
      `platform-otp:${this.clientKey(request)}`,
      PLATFORM_OTP_LIMIT.limit,
      PLATFORM_OTP_LIMIT.windowMs,
      'Too many verification attempts. Request a new code and try again.',
    );

    const challenge = await this.prisma.platformAdminOtp.findUnique({
      where: { tokenHash: hashSecret(dto.challengeToken) },
      include: {
        platformAdmin: {
          include: {
            user: {
              select: {
                id: true,
                email: true,
                name: true,
                status: true,
              },
            },
          },
        },
      },
    });

    if (!challenge || challenge.consumedAt) {
      throw new BadRequestException({
        code: 'INVALID_CHALLENGE',
        message: 'This sign-in challenge is no longer valid. Start again.',
      });
    }

    if (challenge.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException({
        code: 'CODE_EXPIRED',
        message: 'That code has expired. Request a new one to continue.',
      });
    }

    if (challenge.attempts >= PLATFORM_OTP_MAX_ATTEMPTS) {
      throw new HttpException(
        {
          code: 'TOO_MANY_ATTEMPTS',
          message: 'Too many incorrect codes. Start the sign-in again.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const matches = safeEqual(hashSecret(dto.code.trim()), challenge.codeHash);
    if (!matches) {
      const attempts = challenge.attempts + 1;
      await this.prisma.platformAdminOtp.update({
        where: { id: challenge.id },
        data: { attempts },
      });
      throw new BadRequestException({
        code: 'INVALID_CODE',
        message: 'That code is not correct. Check the six digits and try again.',
        details: {
          attemptsRemaining: Math.max(0, PLATFORM_OTP_MAX_ATTEMPTS - attempts),
        },
      });
    }

    if (
      challenge.platformAdmin.status !== PlatformAdminStatus.ACTIVE ||
      challenge.platformAdmin.user.status !== UserStatus.ACTIVE
    ) {
      throw new ForbiddenException({
        code: 'PLATFORM_ACCESS_DENIED',
        message: 'This platform administrator account is not active.',
      });
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.platformAdminOtp.updateMany({
        where: { id: challenge.id, consumedAt: null },
        data: { consumedAt: now },
      });
      if (claimed.count === 0) {
        throw new BadRequestException({
          code: 'INVALID_CHALLENGE',
          message: 'This sign-in challenge has already been used. Start again.',
        });
      }
      await tx.platformAdmin.update({
        where: { id: challenge.platformAdminId },
        data: { lastLoginAt: now },
      });
      await this.audit.recordWith(tx, {
        platformAdminId: challenge.platformAdminId,
        actorEmail: challenge.platformAdmin.user.email,
        action: 'PLATFORM_ADMIN_SIGNED_IN',
        entityType: 'PlatformAdmin',
        entityId: challenge.platformAdminId,
        ...describeRequest(request),
      });
    });

    const admin = await this.loadActiveAdmin(challenge.platformAdmin.userId);
    if (!admin) {
      throw new ForbiddenException({
        code: 'PLATFORM_ACCESS_DENIED',
        message: 'This platform administrator account is not active.',
      });
    }
    return this.issueSession(admin, request);
  }

  async resendOtp(
    dto: ResendPlatformOtpDto,
    request: PlatformAuthRequestLike,
  ): Promise<{
    sent: true;
    expiresInMinutes: number;
    resendAvailableInSeconds: number;
    remainingResends: number;
    devCode?: string;
  }> {
    assertPlatformOrigin(request);
    this.rateLimit.assertAllowed(
      `platform-otp-resend:${this.clientKey(request)}`,
      PLATFORM_OTP_LIMIT.limit,
      PLATFORM_OTP_LIMIT.windowMs,
      'Too many code requests. Please wait a few minutes and try again.',
    );

    const challenge = await this.prisma.platformAdminOtp.findUnique({
      where: { tokenHash: hashSecret(dto.challengeToken) },
      include: {
        platformAdmin: {
          include: {
            user: { select: { email: true, name: true, status: true } },
          },
        },
      },
    });

    if (!challenge || challenge.consumedAt) {
      throw new BadRequestException({
        code: 'INVALID_CHALLENGE',
        message: 'This sign-in challenge is no longer valid. Start again.',
      });
    }
    if (
      challenge.platformAdmin.status !== PlatformAdminStatus.ACTIVE ||
      challenge.platformAdmin.user.status !== UserStatus.ACTIVE
    ) {
      throw new ForbiddenException({
        code: 'PLATFORM_ACCESS_DENIED',
        message: 'This platform administrator account is not active.',
      });
    }

    const now = new Date();
    const wait = Math.max(
      0,
      PLATFORM_OTP_RESEND_COOLDOWN_SECONDS -
        Math.floor((now.getTime() - challenge.lastSentAt.getTime()) / 1000),
    );
    if (wait > 0) {
      throw new HttpException(
        {
          code: 'CODE_JUST_SENT',
          message: `Please wait ${wait} seconds before requesting another code.`,
          retryAfterSeconds: wait,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (challenge.resendCount >= PLATFORM_OTP_MAX_RESENDS) {
      throw new HttpException(
        {
          code: 'TOO_MANY_RESENDS',
          message: 'This challenge has requested too many codes. Start again.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const code = generateVerificationCode();
    await this.prisma.platformAdminOtp.update({
      where: { id: challenge.id },
      data: {
        codeHash: hashSecret(code),
        expiresAt: new Date(
          now.getTime() + PLATFORM_OTP_TTL_MINUTES * 60 * 1000,
        ),
        attempts: 0,
        resendCount: challenge.resendCount + 1,
        lastSentAt: now,
      },
    });
    await this.sendOtpEmail(
      challenge.platformAdmin.user.email,
      challenge.platformAdmin.user.name,
      code,
    );

    return {
      sent: true,
      expiresInMinutes: PLATFORM_OTP_TTL_MINUTES,
      resendAvailableInSeconds: PLATFORM_OTP_RESEND_COOLDOWN_SECONDS,
      remainingResends: PLATFORM_OTP_MAX_RESENDS - (challenge.resendCount + 1),
      ...(this.otpPreviewEnabled() ? { devCode: code } : {}),
    };
  }

  async refresh(
    request: PlatformAuthRequestLike,
    cookieToken?: string | null,
  ): Promise<PlatformAuthResult> {
    assertPlatformOrigin(request);
    const rotated = await this.sessions.rotate(
      cookieToken ?? '',
      describeRequest(request),
      {
        scope: SessionScope.PLATFORM,
        ttlMs: PLATFORM_REFRESH_TOKEN_TTL_MS,
      },
    );

    const admin = await this.loadActiveAdmin(rotated.userId);
    if (!admin) {
      await this.sessions.revokeAllForUser(rotated.userId, SessionScope.PLATFORM);
      throw new ForbiddenException({
        code: 'PLATFORM_ACCESS_DENIED',
        message: 'This platform administrator account is not active.',
      });
    }

    return this.issueSession(admin, request, {
      sessionId: rotated.sessionId,
      refreshToken: rotated.refreshToken,
      expiresAt: rotated.expiresAt,
    });
  }

  async signOut(
    request: PlatformAuthRequestLike,
    cookieToken?: string | null,
  ): Promise<{ signedOut: true }> {
    assertPlatformOrigin(request);
    await this.sessions.revokeByToken(cookieToken);
    return { signedOut: true };
  }

  async me(userId: string): Promise<{ data: PlatformAuthProfile }> {
    const admin = await this.loadActiveAdmin(userId);
    if (!admin) {
      throw new ForbiddenException({
        code: 'PLATFORM_ACCESS_DENIED',
        message: 'This platform administrator account is not active.',
      });
    }
    return { data: this.profile(admin) };
  }

  async acceptInvitation(
    dto: AcceptPlatformInvitationDto,
    request: PlatformAuthRequestLike,
  ): Promise<PlatformAuthResult> {
    this.rateLimit.assertAllowed(
      `platform-invite-accept:${this.clientKey(request)}`,
      PLATFORM_INVITE_LIMIT.limit,
      PLATFORM_INVITE_LIMIT.windowMs,
      'Too many invitation attempts. Please wait a few minutes and try again.',
    );

    const invitation = await this.prisma.platformAdminInvitation.findUnique({
      where: { tokenHash: hashSecret(dto.token) },
    });
    if (
      !invitation ||
      invitation.status !== 'PENDING' ||
      invitation.expiresAt.getTime() <= Date.now()
    ) {
      throw new BadRequestException({
        code: 'INVALID_INVITATION',
        message: 'This invitation is invalid or has expired. Ask for a new one.',
      });
    }

    const email = normalizeEmail(invitation.email);
    const assessment = assessPassword(dto.password, {
      email,
      name: dto.name,
    });
    if (!assessment.valid) {
      throw new BadRequestException({
        code: 'WEAK_PASSWORD',
        message: assessment.issues[0],
        field: 'password',
        details: { issues: assessment.issues },
      });
    }

    const existing = await this.prisma.user.findUnique({
      where: { email },
      include: { platformAdmin: true },
    });
    if (existing?.platformAdmin) {
      throw new ConflictException({
        code: 'PLATFORM_ADMIN_EXISTS',
        message: 'This email already has platform access. Sign in instead.',
      });
    }
    if (existing && existing.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException({
        code: 'ACCOUNT_INACTIVE',
        message: 'This account is not active. Contact another platform administrator.',
      });
    }
    if (existing) {
      if (!existing.passwordHash) {
        throw new BadRequestException({
          code: 'PASSWORD_REQUIRED',
          message: 'This account has no password. Reset it before accepting the invitation.',
        });
      }
      const matches = await bcrypt.compare(dto.password, existing.passwordHash);
      if (!matches) {
        throw new UnauthorizedException({
          code: 'INVALID_CREDENTIALS',
          message: 'Enter the password for your existing account to accept this invitation.',
        });
      }
    }

    const passwordHash = existing
      ? existing.passwordHash
      : await bcrypt.hash(dto.password, PASSWORD_HASH_ROUNDS);
    const now = new Date();

    const admin = await this.prisma.$transaction(async (tx) => {
      const user =
        existing ??
        (await tx.user.create({
          data: {
            name: dto.name.trim(),
            email,
            passwordHash,
            status: UserStatus.ACTIVE,
            emailVerifiedAt: now,
            passwordChangedAt: now,
          },
        }));

      const created = await tx.platformAdmin.create({
        data: {
          userId: user.id,
          role: invitation.role,
          createdById: invitation.invitedById,
        },
      });

      await tx.platformAdminInvitation.update({
        where: { id: invitation.id },
        data: {
          status: 'ACCEPTED',
          acceptedUserId: user.id,
          acceptedAt: now,
        },
      });

      await this.audit.recordWith(tx, {
        platformAdminId: created.id,
        actorEmail: email,
        action: 'PLATFORM_ADMIN_INVITATION_ACCEPTED',
        entityType: 'PlatformAdmin',
        entityId: created.id,
        metadata: { role: invitation.role, invitationId: invitation.id },
        ...describeRequest(request),
      });

      return created;
    });

    const active = await this.loadActiveAdmin(admin.userId);
    if (!active) {
      throw new ForbiddenException({
        code: 'PLATFORM_ACCESS_DENIED',
        message: 'This platform administrator account is not active.',
      });
    }
    return this.issueSession(active, request);
  }

  private async loadActiveAdmin(userId: string): Promise<ActiveAdmin | null> {
    const admin = await this.prisma.platformAdmin.findUnique({
      where: { userId },
      include: {
        user: {
          select: { id: true, email: true, name: true, status: true },
        },
      },
    });
    if (
      !admin ||
      admin.status !== PlatformAdminStatus.ACTIVE ||
      admin.user.status !== UserStatus.ACTIVE
    ) {
      return null;
    }
    return admin;
  }

  private async issueSession(
    admin: ActiveAdmin,
    request: PlatformAuthRequestLike,
    existing?: {
      sessionId: string;
      refreshToken: string;
      expiresAt: Date;
    },
  ): Promise<PlatformAuthResult> {
    const session =
      existing ??
      (await this.sessions.create(
        admin.userId,
        null,
        describeRequest(request),
        {
          scope: SessionScope.PLATFORM,
          ttlMs: PLATFORM_REFRESH_TOKEN_TTL_MS,
        },
      ));

    const payload: PlatformTokenPayload = {
      sub: admin.userId,
      email: admin.user.email,
      scope: 'platform',
      platformRole: admin.role,
      sid: session.sessionId,
    };
    const accessToken = jwt.sign(payload, platformJwtSecret(), {
      expiresIn: PLATFORM_ACCESS_TOKEN_TTL_SECONDS,
    });

    return {
      payload: {
        accessToken,
        tokenType: 'Bearer',
        expiresInSeconds: PLATFORM_ACCESS_TOKEN_TTL_SECONDS,
        profile: this.profile(admin),
      },
      refreshToken: session.refreshToken,
      refreshTokenExpiresAt: session.expiresAt,
    };
  }

  private profile(admin: ActiveAdmin): PlatformAuthProfile {
    return {
      id: admin.id,
      userId: admin.userId,
      email: admin.user.email,
      name: admin.user.name,
      role: admin.role,
      roleLabel: PLATFORM_ROLE_LABELS[admin.role],
      status: admin.status,
      permissions: [...platformPermissionsFor(admin.role)].sort(),
      lastLoginAt: admin.lastLoginAt
        ? admin.lastLoginAt.toISOString()
        : null,
    };
  }

  private async sendOtpEmail(
    email: string | null,
    name: string | null,
    code: string,
  ): Promise<void> {
    if (!email) return;
    const sent = await this.email.sendTransactional({
      to: email,
      subject: 'Your platform administrator sign-in code',
      text: [
        `Hello${name ? ` ${name}` : ''},`,
        '',
        `Your platform administrator verification code is ${code}.`,
        `It expires in ${PLATFORM_OTP_TTL_MINUTES} minutes. If you did not try to sign in, change your password and contact the platform owner.`,
      ].join('\n'),
    });
    if (!sent) {
      this.logger.warn(`Platform OTP email to ${maskEmail(email)} could not be delivered.`);
    }
    if (this.otpPreviewEnabled()) {
      this.logger.log(`[dev] Platform OTP for ${maskEmail(email)}: ${code}`);
    }
  }

  private otpPreviewEnabled(): boolean {
    return (
      process.env.NODE_ENV !== 'production' && this.email.activeTransport === 'log'
    );
  }

  private clientKey(request: PlatformAuthRequestLike): string {
    return describeRequest(request).ipAddress ?? 'unknown';
  }

  private invalidCredentials(): UnauthorizedException {
    return new UnauthorizedException({
      code: 'INVALID_CREDENTIALS',
      message: GENERIC_LOGIN_ERROR,
    });
  }

  /**
   * Only reached after the password matched, so this cannot be used to discover
   * whether an arbitrary email belongs to a suspended administrator.
   */
  private accountUnavailable(
    userStatus: UserStatus,
    adminStatus: PlatformAdminStatus,
  ): ForbiddenException {
    if (adminStatus === PlatformAdminStatus.SUSPENDED) {
      return new ForbiddenException({
        code: 'PLATFORM_ACCESS_DENIED',
        message:
          'Platform administrator access for this account is suspended. Contact a Super Admin.',
      });
    }
    if (userStatus === UserStatus.DEACTIVATED) {
      return new ForbiddenException({
        code: 'ACCOUNT_DEACTIVATED',
        message:
          'This account has been deactivated. Contact another platform administrator.',
      });
    }
    return new ForbiddenException({
      code: 'ACCOUNT_SUSPENDED',
      message:
        'This account is suspended. Contact another platform administrator.',
    });
  }

  private accountLocked(until: Date, now: Date): HttpException {
    const minutes = Math.max(
      1,
      Math.ceil((until.getTime() - now.getTime()) / 60_000),
    );
    return new HttpException(
      {
        code: 'ACCOUNT_LOCKED',
        message: `Too many failed sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
        retryAfterSeconds: minutes * 60,
      },
      HttpStatus.LOCKED,
    );
  }

  private async wastePasswordComparison(password: string): Promise<void> {
    if (!this.dummyHashPromise) {
      this.dummyHashPromise = bcrypt.hash(
        'unused-platform-placeholder-password',
        PASSWORD_HASH_ROUNDS,
      );
    }
    await bcrypt.compare(password, await this.dummyHashPromise).catch(() => false);
  }
}
