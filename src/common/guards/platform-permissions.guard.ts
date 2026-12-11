import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PlatformAdminStatus, UserStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { PLATFORM_PERMISSIONS_KEY } from '../decorators/require-platform-permission.decorator';
import {
  PLATFORM_PERMISSION_CATALOGUE,
  platformPermissionsFor,
  type PlatformPermissionKey,
} from '../../modules/platform/admin/platform-permission-catalogue';
import type {
  PlatformAdminActor,
  PlatformRequestLike,
} from '../../modules/platform/admin/platform-admin.types';

@Injectable()
export class PlatformPermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<PlatformRequestLike>();
    const userId = request.platform?.sub ?? request.user?.sub;
    if (!userId) {
      throw new ForbiddenException({
        code: 'PLATFORM_ACCESS_DENIED',
        message: 'Platform administrator access is required.',
      });
    }

    const admin = await this.prisma.platformAdmin.findUnique({
      where: { userId },
      include: {
        user: { select: { email: true, name: true, status: true } },
      },
    });

    if (
      !admin ||
      admin.status !== PlatformAdminStatus.ACTIVE ||
      admin.user.status !== UserStatus.ACTIVE
    ) {
      throw new ForbiddenException({
        code: 'PLATFORM_ACCESS_DENIED',
        message: 'This platform administrator account is not active.',
      });
    }

    const permissions = platformPermissionsFor(admin.role);
    const actor: PlatformAdminActor = {
      id: admin.id,
      userId: admin.userId,
      email: admin.user.email,
      name: admin.user.name,
      role: admin.role,
      status: admin.status,
      permissions,
    };
    request.platformAdmin = actor;

    const required = this.reflector.getAllAndOverride<PlatformPermissionKey[] | undefined>(
      PLATFORM_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required || required.length === 0) {
      return true;
    }

    const missing = required.filter((permission) => !permissions.has(permission));
    if (missing.length === 0) {
      return true;
    }

    const labels = missing.map(
      (key) =>
        PLATFORM_PERMISSION_CATALOGUE.find((entry) => entry.key === key)?.label ?? key,
    );
    throw new ForbiddenException({
      code: 'PLATFORM_PERMISSION_DENIED',
      message: `Your platform role does not allow this action (${labels.join(', ')}).`,
    });
  }
}
