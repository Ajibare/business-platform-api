import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AnnouncementAudience,
  AnnouncementStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../../database/prisma.service';
import type { PlatformAdminActor } from '../platform-admin.types';
import { PlatformAuditService } from '../platform-audit.service';
import { paginated, pagination } from '../admin-pagination';
import {
  AnnouncementListQueryDto,
  CreateAnnouncementDto,
  PublishAnnouncementDto,
  UpdateAnnouncementDto,
} from '../dto/admin.dto';

@Injectable()
export class AdminAnnouncementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
  ) {}

  async findAll(query: AnnouncementListQueryDto) {
    const { page, limit, skip, take } = pagination(query);
    const where: Prisma.AnnouncementWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.audience ? { audience: query.audience } : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { body: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, announcements] = await Promise.all([
      this.prisma.announcement.count({ where }),
      this.prisma.announcement.findMany({
        where,
        orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
        skip,
        take,
        include: {
          _count: { select: { reads: true, targets: true } },
        },
      }),
    ]);

    return paginated(announcements, total, page, limit);
  }

  async findOne(id: string) {
    const announcement = await this.prisma.announcement.findUnique({
      where: { id },
      include: {
        targets: {
          include: {
            organization: { select: { id: true, name: true, slug: true } },
          },
        },
        _count: { select: { reads: true, targets: true } },
        reads: {
          orderBy: { readAt: 'desc' },
          take: 50,
          include: {
            user: { select: { id: true, name: true, email: true } },
            organization: { select: { id: true, name: true, slug: true } },
          },
        },
      },
    });
    if (!announcement) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Announcement not found.',
      });
    }

    const eligibleOrganisations =
      announcement.audience === AnnouncementAudience.ALL_ORGANISATIONS
        ? await this.prisma.organization.count({ where: { status: 'ACTIVE' } })
        : announcement._count.targets;

    return {
      data: {
        ...announcement,
        stats: {
          eligibleOrganisations,
          readCount: announcement._count.reads,
          readRate:
            eligibleOrganisations > 0
              ? Math.round(
                  (announcement._count.reads / eligibleOrganisations) * 10000,
                ) / 100
              : 0,
        },
      },
    };
  }

  async create(actor: PlatformAdminActor, dto: CreateAnnouncementDto) {
    const targetIds = this.normaliseTargets(dto.targetOrganizationIds);
    await this.ensureTargets(targetIds);

    const announcement = await this.prisma.$transaction(async (tx) => {
      const created = await tx.announcement.create({
        data: {
          title: dto.title,
          body: dto.body,
          status: AnnouncementStatus.DRAFT,
          audience: dto.audience,
          publishAt: dto.publishAt ? new Date(dto.publishAt) : null,
          expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
          isPinned: dto.isPinned,
          createdById: actor.id,
          ...(targetIds.length > 0
            ? {
                targets: {
                  createMany: {
                    data: targetIds.map((organizationId) => ({
                      organizationId,
                    })),
                  },
                },
              }
            : {}),
        },
      });
      await this.audit.recordWith(tx, {
        platformAdminId: actor.id,
        actorEmail: actor.email,
        action: 'ANNOUNCEMENT_CREATED',
        entityType: 'Announcement',
        entityId: created.id,
        metadata: {
          title: created.title,
          audience: created.audience,
          targetCount: targetIds.length,
        },
      });
      return created;
    });

    return this.findOne(announcement.id);
  }

  async update(
    actor: PlatformAdminActor,
    id: string,
    dto: UpdateAnnouncementDto,
  ) {
    await this.ensureAnnouncement(id);
    const targetIds =
      dto.targetOrganizationIds !== undefined
        ? this.normaliseTargets(dto.targetOrganizationIds)
        : undefined;
    if (targetIds) await this.ensureTargets(targetIds);

    await this.prisma.$transaction(async (tx) => {
      await tx.announcement.update({
        where: { id },
        data: {
          ...(dto.title !== undefined ? { title: dto.title } : {}),
          ...(dto.body !== undefined ? { body: dto.body } : {}),
          ...(dto.audience !== undefined ? { audience: dto.audience } : {}),
          ...(dto.publishAt !== undefined
            ? { publishAt: dto.publishAt ? new Date(dto.publishAt) : null }
            : {}),
          ...(dto.expiresAt !== undefined
            ? { expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null }
            : {}),
          ...(dto.isPinned !== undefined ? { isPinned: dto.isPinned } : {}),
        },
      });

      if (targetIds) {
        await tx.announcementOrganisation.deleteMany({
          where: { announcementId: id },
        });
        if (targetIds.length > 0) {
          await tx.announcementOrganisation.createMany({
            data: targetIds.map((organizationId) => ({
              announcementId: id,
              organizationId,
            })),
          });
        }
      }

      await this.audit.recordWith(tx, {
        platformAdminId: actor.id,
        actorEmail: actor.email,
        action: 'ANNOUNCEMENT_UPDATED',
        entityType: 'Announcement',
        entityId: id,
        metadata: {
          changes: Object.entries(dto)
            .filter(([, value]) => value !== undefined)
            .map(([key]) => key),
          targetCount: targetIds?.length,
        },
      });
    });

    return this.findOne(id);
  }

  async publish(
    actor: PlatformAdminActor,
    id: string,
    dto: PublishAnnouncementDto,
  ) {
    const announcement = await this.ensureAnnouncement(id);
    const publishAt = dto.publishAt ? new Date(dto.publishAt) : new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.announcement.update({
        where: { id },
        data: {
          status: AnnouncementStatus.PUBLISHED,
          publishAt,
          ...(announcement.expiresAt &&
          announcement.expiresAt.getTime() <= publishAt.getTime()
            ? { expiresAt: null }
            : {}),
        },
      });
      await this.audit.recordWith(tx, {
        platformAdminId: actor.id,
        actorEmail: actor.email,
        action: 'ANNOUNCEMENT_PUBLISHED',
        entityType: 'Announcement',
        entityId: id,
        metadata: { publishAt: publishAt.toISOString() },
      });
    });

    return this.findOne(id);
  }

  async archive(actor: PlatformAdminActor, id: string) {
    await this.ensureAnnouncement(id);
    await this.prisma.$transaction(async (tx) => {
      await tx.announcement.update({
        where: { id },
        data: { status: AnnouncementStatus.ARCHIVED },
      });
      await this.audit.recordWith(tx, {
        platformAdminId: actor.id,
        actorEmail: actor.email,
        action: 'ANNOUNCEMENT_ARCHIVED',
        entityType: 'Announcement',
        entityId: id,
        metadata: {},
      });
    });
    return this.findOne(id);
  }

  async remove(actor: PlatformAdminActor, id: string) {
    const announcement = await this.ensureAnnouncement(id);
    if (announcement.status === AnnouncementStatus.PUBLISHED) {
      throw new BadRequestException({
        code: 'ANNOUNCEMENT_PUBLISHED',
        message: 'Archive a published announcement before deleting it.',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.announcementRead.deleteMany({ where: { announcementId: id } });
      await tx.announcementOrganisation.deleteMany({
        where: { announcementId: id },
      });
      await tx.announcement.delete({ where: { id } });
      await this.audit.recordWith(tx, {
        platformAdminId: actor.id,
        actorEmail: actor.email,
        action: 'ANNOUNCEMENT_DELETED',
        entityType: 'Announcement',
        entityId: id,
        metadata: { title: announcement.title },
      });
    });

    return { data: { id } };
  }

  private async ensureAnnouncement(id: string) {
    const announcement = await this.prisma.announcement.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        status: true,
        expiresAt: true,
      },
    });
    if (!announcement) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Announcement not found.',
      });
    }
    return announcement;
  }

  private normaliseTargets(ids?: string[]) {
    return Array.from(new Set((ids ?? []).filter(Boolean)));
  }

  private async ensureTargets(ids: string[]) {
    if (ids.length === 0) return;
    const found = await this.prisma.organization.count({
      where: { id: { in: ids } },
    });
    if (found !== ids.length) {
      throw new BadRequestException({
        code: 'INVALID_TARGET',
        message: 'One or more target organisations do not exist.',
      });
    }
  }
}
