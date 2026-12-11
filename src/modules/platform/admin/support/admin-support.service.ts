import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, SupportTicketStatus } from '@prisma/client';
import { PrismaService } from '../../../../database/prisma.service';
import type { PlatformAdminActor } from '../platform-admin.types';
import { PlatformAuditService } from '../platform-audit.service';
import { paginated, pagination } from '../admin-pagination';
import {
  CreateSupportNoteDto,
  CreateSupportTicketDto,
  SupportTicketListQueryDto,
  UpdateSupportTicketDto,
} from '../dto/admin.dto';

@Injectable()
export class AdminSupportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
  ) {}

  async findAll(query: SupportTicketListQueryDto) {
    const { page, limit, skip, take } = pagination(query);
    const where: Prisma.SupportTicketWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.organizationId
        ? { organizationId: query.organizationId }
        : {}),
      ...(query.search
        ? {
            OR: [
              { subject: { contains: query.search, mode: 'insensitive' } },
              { description: { contains: query.search, mode: 'insensitive' } },
              {
                organization: {
                  name: { contains: query.search, mode: 'insensitive' },
                },
              },
            ],
          }
        : {}),
    };

    const [total, tickets] = await Promise.all([
      this.prisma.supportTicket.count({ where }),
      this.prisma.supportTicket.findMany({
        where,
        orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
        skip,
        take,
        include: {
          organization: { select: { id: true, name: true, slug: true } },
          _count: { select: { notes: true } },
        },
      }),
    ]);

    return paginated(tickets, total, page, limit);
  }

  async findOne(id: string) {
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id },
      include: {
        organization: { select: { id: true, name: true, slug: true } },
        notes: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!ticket) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Support ticket not found.',
      });
    }
    return { data: ticket };
  }

  async create(actor: PlatformAdminActor, dto: CreateSupportTicketDto) {
    if (dto.organizationId) {
      await this.ensureOrganisation(dto.organizationId);
    }
    if (dto.assigneePlatformAdminId) {
      await this.ensureAssignee(dto.assigneePlatformAdminId);
    }

    const ticket = await this.prisma.$transaction(async (tx) => {
      const created = await tx.supportTicket.create({
        data: {
          organizationId: dto.organizationId ?? null,
          subject: dto.subject,
          description: dto.description,
          priority: dto.priority,
          assigneePlatformAdminId: dto.assigneePlatformAdminId ?? null,
          createdByUserId: null,
        },
      });
      await this.audit.recordWith(tx, {
        platformAdminId: actor.id,
        actorEmail: actor.email,
        action: 'SUPPORT_TICKET_CREATED',
        entityType: 'SupportTicket',
        entityId: created.id,
        metadata: {
          organizationId: created.organizationId,
          subject: created.subject,
          priority: created.priority,
        },
      });
      return created;
    });

    return this.findOne(ticket.id);
  }

  async update(
    actor: PlatformAdminActor,
    id: string,
    dto: UpdateSupportTicketDto,
  ) {
    const ticket = await this.ensureTicket(id);
    if (dto.assigneePlatformAdminId) {
      await this.ensureAssignee(dto.assigneePlatformAdminId);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.supportTicket.update({
        where: { id },
        data: {
          ...(dto.status !== undefined
            ? {
                status: dto.status,
                ...(dto.status === SupportTicketStatus.CLOSED
                  ? { closedAt: new Date() }
                  : {}),
                ...(dto.status !== SupportTicketStatus.CLOSED
                  ? { closedAt: null }
                  : {}),
              }
            : {}),
          ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
          ...(dto.assigneePlatformAdminId !== undefined
            ? { assigneePlatformAdminId: dto.assigneePlatformAdminId }
            : {}),
        },
      });
      await this.audit.recordWith(tx, {
        platformAdminId: actor.id,
        actorEmail: actor.email,
        action: 'SUPPORT_TICKET_UPDATED',
        entityType: 'SupportTicket',
        entityId: id,
        metadata: {
          from: {
            status: ticket.status,
            priority: ticket.priority,
            assigneePlatformAdminId: ticket.assigneePlatformAdminId,
          },
          changes: Object.entries(dto)
            .filter(([, value]) => value !== undefined)
            .map(([key]) => key),
        },
      });
    });

    return this.findOne(id);
  }

  async addNote(
    actor: PlatformAdminActor,
    id: string,
    dto: CreateSupportNoteDto,
  ) {
    await this.ensureTicket(id);

    const note = await this.prisma.$transaction(async (tx) => {
      const created = await tx.supportTicketNote.create({
        data: {
          ticketId: id,
          authorPlatformAdminId: actor.id,
          body: dto.body,
          isInternal: dto.isInternal ?? true,
        },
      });
      await this.audit.recordWith(tx, {
        platformAdminId: actor.id,
        actorEmail: actor.email,
        action: 'SUPPORT_TICKET_NOTE_ADDED',
        entityType: 'SupportTicket',
        entityId: id,
        metadata: {
          noteId: created.id,
          isInternal: created.isInternal,
        },
      });
      return created;
    });

    return { data: note };
  }

  private async ensureTicket(id: string) {
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        priority: true,
        assigneePlatformAdminId: true,
      },
    });
    if (!ticket) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Support ticket not found.',
      });
    }
    return ticket;
  }

  private async ensureOrganisation(id: string) {
    const organisation = await this.prisma.organization.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!organisation) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Organisation not found.',
      });
    }
  }

  private async ensureAssignee(id: string) {
    const admin = await this.prisma.platformAdmin.findUnique({
      where: { id },
      select: { id: true, status: true },
    });
    if (!admin || admin.status !== 'ACTIVE') {
      throw new BadRequestException({
        code: 'INVALID_ASSIGNEE',
        message: 'Assignee must be an active platform administrator.',
      });
    }
  }
}
