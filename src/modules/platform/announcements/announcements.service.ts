import { Injectable, NotFoundException } from '@nestjs/common';
import {
  AnnouncementAudience,
  AnnouncementStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma.service';

@Injectable()
export class AnnouncementsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    organizationId: string,
    userId: string,
    query: { limit?: number },
  ) {
    const now = new Date();
    const limit = Math.min(Math.max(query.limit ?? 25, 1), 100);
    const where: Prisma.AnnouncementWhereInput = {
      status: AnnouncementStatus.PUBLISHED,
      AND: [
        { OR: [{ publishAt: null }, { publishAt: { lte: now } }] },
        { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        {
          OR: [
            { audience: AnnouncementAudience.ALL_ORGANISATIONS },
            {
              audience: AnnouncementAudience.SELECTED_ORGANISATIONS,
              targets: { some: { organizationId } },
            },
          ],
        },
      ],
    };

    const announcements = await this.prisma.announcement.findMany({
      where,
      orderBy: [
        { isPinned: 'desc' },
        { publishAt: 'desc' },
        { createdAt: 'desc' },
      ],
      take: limit,
      select: {
        id: true,
        title: true,
        body: true,
        isPinned: true,
        publishAt: true,
        expiresAt: true,
        createdAt: true,
        reads: {
          where: { userId },
          select: { readAt: true },
          take: 1,
        },
      },
    });

    return {
      data: announcements.map((announcement) => ({
        id: announcement.id,
        title: announcement.title,
        body: announcement.body,
        isPinned: announcement.isPinned,
        publishAt: announcement.publishAt,
        expiresAt: announcement.expiresAt,
        createdAt: announcement.createdAt,
        readAt: announcement.reads[0]?.readAt ?? null,
        isRead: Boolean(announcement.reads[0]),
      })),
    };
  }

  async unreadCount(organizationId: string, userId: string) {
    const now = new Date();
    const count = await this.prisma.announcement.count({
      where: {
        status: AnnouncementStatus.PUBLISHED,
        AND: [
          { OR: [{ publishAt: null }, { publishAt: { lte: now } }] },
          { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          {
            OR: [
              { audience: AnnouncementAudience.ALL_ORGANISATIONS },
              {
                audience: AnnouncementAudience.SELECTED_ORGANISATIONS,
                targets: { some: { organizationId } },
              },
            ],
          },
        ],
        reads: { none: { userId } },
      },
    });

    return { data: { unread: count } };
  }

  async markRead(
    organizationId: string,
    userId: string,
    announcementId: string,
  ) {
    const now = new Date();
    const announcement = await this.prisma.announcement.findFirst({
      where: {
        id: announcementId,
        status: AnnouncementStatus.PUBLISHED,
        AND: [
          { OR: [{ publishAt: null }, { publishAt: { lte: now } }] },
          { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          {
            OR: [
              { audience: AnnouncementAudience.ALL_ORGANISATIONS },
              {
                audience: AnnouncementAudience.SELECTED_ORGANISATIONS,
                targets: { some: { organizationId } },
              },
            ],
          },
        ],
      },
      select: { id: true },
    });
    if (!announcement) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Announcement not found.',
      });
    }

    const read = await this.prisma.announcementRead.upsert({
      where: {
        announcementId_userId: { announcementId, userId },
      },
      create: {
        announcementId,
        organizationId,
        userId,
      },
      update: {},
    });

    return { data: { announcementId, readAt: read.readAt } };
  }
}
