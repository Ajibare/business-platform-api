import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../database/prisma.service';

export interface PlatformAuditEntry {
  platformAdminId?: string | null;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
}

interface AuditClient {
  platformAuditLog: {
    create(args: { data: Prisma.PlatformAuditLogUncheckedCreateInput }): Promise<unknown>;
  };
}

@Injectable()
export class PlatformAuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: PlatformAuditEntry): Promise<void> {
    await this.recordWith(this.prisma, entry);
  }

  async recordWith(client: AuditClient, entry: PlatformAuditEntry): Promise<void> {
    await client.platformAuditLog.create({
      data: {
        platformAdminId: entry.platformAdminId ?? null,
        actorEmail: entry.actorEmail ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        metadata: (entry.metadata ?? {}) as Prisma.InputJsonValue,
        ipAddress: entry.ipAddress ?? null,
        userAgent: entry.userAgent ?? null,
      },
    });
  }

  async findAll(query: {
    limit?: number;
    cursor?: string;
    action?: string;
    entityType?: string;
  }) {
    const take = Math.min(Math.max(query.limit ?? 50, 1), 200);
    const rows = await this.prisma.platformAuditLog.findMany({
      where: {
        ...(query.action ? { action: query.action } : {}),
        ...(query.entityType ? { entityType: query.entityType } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: take + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > take;
    const data = hasMore ? rows.slice(0, take) : rows;
    return {
      data,
      meta: {
        hasMore,
        nextCursor: hasMore ? data[data.length - 1]?.id ?? null : null,
      },
    };
  }
}
