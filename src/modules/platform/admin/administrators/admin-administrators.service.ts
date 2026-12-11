import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  PlatformAdminStatus,
  PlatformInvitationStatus,
  PlatformRole,
} from '@prisma/client';
import { PrismaService } from '../../../../database/prisma.service';
import { EmailService } from '../../notifications/email.service';
import { generateOpaqueToken, hashSecret, normalizeEmail } from '../../auth/auth.utils';
import { PLATFORM_INVITATION_TTL_DAYS } from '../auth/platform-auth.constants';
import type { PlatformAdminActor } from '../platform-admin.types';
import { PlatformAuditService } from '../platform-audit.service';
import {
  InvitePlatformAdminDto,
  PlatformAdminListQueryDto,
  UpdatePlatformAdminDto,
} from '../dto/admin.dto';

@Injectable()
export class AdminAdministratorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
    private readonly email: EmailService,
  ) {}

  async findAll(query: PlatformAdminListQueryDto) {
    const admins = await this.prisma.platformAdmin.findMany({
      where: query.search
        ? {
            user: {
              OR: [
                {
                  name: { contains: query.search, mode: 'insensitive' },
                },
                {
                  email: { contains: query.search, mode: 'insensitive' },
                },
              ],
            },
          }
        : undefined,
      orderBy: { createdAt: 'asc' },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            status: true,
            lastLoginAt: true,
          },
        },
      },
    });
    return { data: admins };
  }

  async listInvitations() {
    const invitations = await this.prisma.platformAdminInvitation.findMany({
      where: { status: PlatformInvitationStatus.PENDING },
      orderBy: { createdAt: 'desc' },
    });
    return { data: invitations };
  }

  async invite(actor: PlatformAdminActor, dto: InvitePlatformAdminDto) {
    const email = normalizeEmail(dto.email);
    const existingAdmin = await this.prisma.platformAdmin.findFirst({
      where: { user: { email } },
      select: { id: true },
    });
    if (existingAdmin) {
      throw new ConflictException({
        code: 'PLATFORM_ADMIN_EXISTS',
        message: 'This email already has platform administrator access.',
      });
    }

    await this.prisma.platformAdminInvitation.updateMany({
      where: {
        email,
        status: PlatformInvitationStatus.PENDING,
      },
      data: { status: PlatformInvitationStatus.REVOKED },
    });

    const token = generateOpaqueToken();
    const expiresAt = new Date(
      Date.now() + PLATFORM_INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000,
    );
    const invitation = await this.prisma.platformAdminInvitation.create({
      data: {
        email,
        role: dto.role,
        tokenHash: hashSecret(token),
        expiresAt,
        invitedById: actor.id,
      },
    });

    const inviteUrl = `${this.adminAppUrl()}/accept-invitation?token=${token}`;
    const delivered = await this.email.sendTransactional({
      to: email,
      subject: 'You are invited to the Pharmacy Stock Intelligence platform console',
      text: [
        `You have been invited to the platform administration console as ${dto.role}.`,
        '',
        `Accept the invitation here. The link expires in ${PLATFORM_INVITATION_TTL_DAYS} days and can only be used once:`,
        '',
        inviteUrl,
        '',
        'If you were not expecting this invitation you can ignore this email.',
      ].join('\n'),
    });

    await this.audit.record({
      platformAdminId: actor.id,
      actorEmail: actor.email,
      action: 'PLATFORM_ADMIN_INVITED',
      entityType: 'PlatformAdminInvitation',
      entityId: invitation.id,
      metadata: { email, role: dto.role, emailDelivered: delivered },
    });

    return {
      data: invitation,
      emailDelivered: delivered,
      ...(process.env.NODE_ENV !== 'production' &&
      this.email.activeTransport === 'log'
        ? { devToken: token, devInviteUrl: inviteUrl }
        : {}),
    };
  }

  async update(
    actor: PlatformAdminActor,
    id: string,
    dto: UpdatePlatformAdminDto,
  ) {
    const admin = await this.prisma.platformAdmin.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, email: true, name: true } },
      },
    });
    if (!admin) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Platform administrator not found.',
      });
    }
    if (admin.id === actor.id) {
      if (dto.status && dto.status !== PlatformAdminStatus.ACTIVE) {
        throw new ForbiddenException({
          code: 'SELF_SUSPEND_FORBIDDEN',
          message: 'You cannot suspend your own administrator account.',
        });
      }
      if (dto.role && dto.role !== admin.role) {
        throw new ForbiddenException({
          code: 'SELF_ROLE_CHANGE_FORBIDDEN',
          message: 'You cannot change your own administrator role.',
        });
      }
    }

    const losingSuperAdmin =
      admin.role === PlatformRole.SUPER_ADMIN &&
      ((dto.role !== undefined && dto.role !== PlatformRole.SUPER_ADMIN) ||
        dto.status === PlatformAdminStatus.SUSPENDED);
    if (losingSuperAdmin) {
      const remaining = await this.prisma.platformAdmin.count({
        where: {
          id: { not: id },
          role: PlatformRole.SUPER_ADMIN,
          status: PlatformAdminStatus.ACTIVE,
        },
      });
      if (remaining === 0) {
        throw new BadRequestException({
          code: 'LAST_SUPER_ADMIN',
          message: 'At least one active super administrator must remain.',
        });
      }
    }

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.platformAdmin.update({
        where: { id },
        data: {
          ...(dto.role !== undefined ? { role: dto.role } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
        },
      });

      if (
        dto.status !== undefined &&
        dto.status !== PlatformAdminStatus.ACTIVE
      ) {
        await tx.authSession.updateMany({
          where: { userId: admin.userId, scope: 'PLATFORM', revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await this.audit.recordWith(tx, {
        platformAdminId: actor.id,
        actorEmail: actor.email,
        action: 'PLATFORM_ADMIN_UPDATED',
        entityType: 'PlatformAdmin',
        entityId: updated.id,
        metadata: {
          targetEmail: admin.user.email,
          from: { role: admin.role, status: admin.status },
          to: {
            role: dto.role ?? admin.role,
            status: dto.status ?? admin.status,
          },
        },
      });
    });

    return this.findOne(id);
  }

  async revokeInvitation(actor: PlatformAdminActor, id: string) {
    const invitation = await this.prisma.platformAdminInvitation.findUnique({
      where: { id },
    });
    if (!invitation) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Invitation not found.',
      });
    }
    if (invitation.status !== PlatformInvitationStatus.PENDING) {
      throw new BadRequestException({
        code: 'INVITATION_NOT_PENDING',
        message: 'This invitation is no longer pending.',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.platformAdminInvitation.update({
        where: { id },
        data: { status: PlatformInvitationStatus.REVOKED },
      });
      await this.audit.recordWith(tx, {
        platformAdminId: actor.id,
        actorEmail: actor.email,
        action: 'PLATFORM_ADMIN_INVITATION_REVOKED',
        entityType: 'PlatformAdminInvitation',
        entityId: id,
        metadata: { email: invitation.email },
      });
    });

    return { data: { id } };
  }

  private async findOne(id: string) {
    const admin = await this.prisma.platformAdmin.findUnique({
      where: { id },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            status: true,
            lastLoginAt: true,
          },
        },
      },
    });
    if (!admin) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Platform administrator not found.',
      });
    }
    return { data: admin };
  }

  private adminAppUrl() {
    return (process.env.APP_ADMIN_URL ?? 'http://localhost:3002').replace(
      /\/+$/,
      '',
    );
  }
}
