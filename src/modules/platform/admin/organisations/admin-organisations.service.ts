import { Injectable, NotFoundException } from '@nestjs/common';
import { OrganizationStatus, Prisma, SessionScope } from '@prisma/client';
import { PrismaService } from '../../../../database/prisma.service';
import type { PlatformAdminActor } from '../platform-admin.types';
import { PlatformAuditService } from '../platform-audit.service';
import { paginated, pagination } from '../admin-pagination';
import {
  OrganisationListQueryDto,
  UpdateOrganisationStatusDto,
} from '../dto/admin.dto';

@Injectable()
export class AdminOrganisationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
  ) {}

  async findAll(query: OrganisationListQueryDto) {
    const { page, limit, skip, take } = pagination(query);
    const where: Prisma.OrganizationWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { slug: { contains: query.search, mode: 'insensitive' } },
              { phone: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, organisations] = await Promise.all([
      this.prisma.organization.count({ where }),
      this.prisma.organization.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: {
          _count: {
            select: {
              memberships: true,
              branches: true,
              products: true,
              sales: true,
            },
          },
          subscriptions: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: { plan: { select: { id: true, name: true, code: true } } },
          },
        },
      }),
    ]);

    return paginated(
      organisations.map((organisation) => ({
        ...organisation,
        subscription: organisation.subscriptions[0] ?? null,
        subscriptions: undefined,
      })),
      total,
      page,
      limit,
    );
  }

  async findOne(id: string) {
    const organisation = await this.prisma.organization.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            memberships: true,
            branches: true,
            products: true,
            sales: true,
            supportTickets: true,
          },
        },
        subscriptions: {
          orderBy: { createdAt: 'desc' },
          take: 5,
          include: { plan: true },
        },
        featureOverrides: {
          include: { feature: true },
          orderBy: { createdAt: 'desc' },
        },
        memberships: {
          take: 50,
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
        },
        supportTickets: {
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
      },
    });
    if (!organisation) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Organisation not found.',
      });
    }

    const recentAudit = await this.prisma.platformAuditLog.findMany({
      where: {
        OR: [
          { entityType: 'Organization', entityId: id },
          { entityType: 'Subscription', metadata: { path: ['organizationId'], equals: id } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });

    return {
      data: {
        ...organisation,
        recentPlatformAudit: recentAudit,
      },
    };
  }

  async setStatus(
    actor: PlatformAdminActor,
    id: string,
    dto: UpdateOrganisationStatusDto,
  ) {
    const organisation = await this.prisma.organization.findUnique({
      where: { id },
      select: { id: true, name: true, status: true },
    });
    if (!organisation) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Organisation not found.',
      });
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id },
        data: {
          status: dto.status,
          suspendedAt:
            dto.status === OrganizationStatus.ACTIVE ? null : now,
          suspendedReason:
            dto.status === OrganizationStatus.ACTIVE
              ? null
              : dto.reason?.trim() || null,
        },
      });

      if (dto.status !== OrganizationStatus.ACTIVE) {
        const members = await tx.membership.findMany({
          where: { organizationId: id },
          select: { userId: true },
        });
        if (members.length > 0) {
          await tx.authSession.updateMany({
            where: {
              userId: { in: members.map((member) => member.userId) },
              scope: SessionScope.WORKSPACE,
              revokedAt: null,
            },
            data: { revokedAt: now },
          });
        }
      }

      await this.audit.recordWith(tx, {
        platformAdminId: actor.id,
        actorEmail: actor.email,
        action: 'ORGANISATION_STATUS_CHANGED',
        entityType: 'Organization',
        entityId: id,
        metadata: {
          organizationId: id,
          from: organisation.status,
          to: dto.status,
          reason: dto.reason ?? null,
        },
      });
    });

    return this.findOne(id);
  }
}
