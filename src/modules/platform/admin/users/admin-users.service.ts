import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, SessionScope, UserStatus } from '@prisma/client';
import { PrismaService } from '../../../../database/prisma.service';
import type { PlatformAdminActor } from '../platform-admin.types';
import { PlatformAuditService } from '../platform-audit.service';
import { paginated, pagination } from '../admin-pagination';
import {
  UpdateUserStatusDto,
  UserListQueryDto,
} from '../dto/admin.dto';

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
  ) {}

  async findAll(query: UserListQueryDto) {
    const { page, limit, skip, take } = pagination(query);
    const where: Prisma.UserWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.organizationId
        ? { memberships: { some: { organizationId: query.organizationId } } }
        : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { email: { contains: query.search, mode: 'insensitive' } },
              { phone: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, users] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          status: true,
          emailVerifiedAt: true,
          lastLoginAt: true,
          createdAt: true,
          platformAdmin: {
            select: { id: true, role: true, status: true },
          },
          memberships: {
            orderBy: { createdAt: 'asc' },
            select: {
              role: true,
              active: true,
              status: true,
              organization: {
                select: { id: true, name: true, slug: true, status: true },
              },
            },
          },
        },
      }),
    ]);

    return paginated(users, total, page, limit);
  }

  async findOne(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        status: true,
        emailVerifiedAt: true,
        phoneVerifiedAt: true,
        lastLoginAt: true,
        failedLoginAttempts: true,
        lockedUntil: true,
        createdAt: true,
        updatedAt: true,
        platformAdmin: true,
        memberships: {
          orderBy: { createdAt: 'asc' },
          include: {
            organization: {
              select: {
                id: true,
                name: true,
                slug: true,
                status: true,
              },
            },
          },
        },
      },
    });
    if (!user) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'User not found.',
      });
    }
    return { data: user };
  }

  async setStatus(
    actor: PlatformAdminActor,
    id: string,
    dto: UpdateUserStatusDto,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        status: true,
        platformAdmin: { select: { id: true } },
      },
    });
    if (!user) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'User not found.',
      });
    }
    if (user.platformAdmin) {
      throw new BadRequestException({
        code: 'PLATFORM_ADMIN_ACCOUNT',
        message:
          'This account is a platform administrator. Manage it from the Administrators page.',
      });
    }
    if (actor.userId === id && dto.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException({
        code: 'SELF_SUSPEND_FORBIDDEN',
        message: 'You cannot suspend your own account.',
      });
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: {
          status: dto.status,
          ...(dto.status === UserStatus.ACTIVE
            ? { failedLoginAttempts: 0, lockedUntil: null }
            : {}),
        },
      });

      if (dto.status !== UserStatus.ACTIVE) {
        await tx.authSession.updateMany({
          where: { userId: id, scope: SessionScope.WORKSPACE, revokedAt: null },
          data: { revokedAt: now },
        });
      }

      await this.audit.recordWith(tx, {
        platformAdminId: actor.id,
        actorEmail: actor.email,
        action: 'PLATFORM_USER_STATUS_CHANGED',
        entityType: 'User',
        entityId: id,
        metadata: {
          from: user.status,
          to: dto.status,
          reason: dto.reason ?? null,
          userEmail: user.email,
        },
      });
    });

    return this.findOne(id);
  }
}
