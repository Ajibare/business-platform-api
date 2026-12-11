import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../database/prisma.service';
import type { PlatformAdminActor } from '../platform-admin.types';
import { PlatformAuditService } from '../platform-audit.service';
import { CreateFeatureDto, UpdateFeatureDto } from '../dto/admin.dto';

@Injectable()
export class AdminFeaturesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
  ) {}

  async findAll() {
    const features = await this.prisma.feature.findMany({
      orderBy: [{ group: 'asc' }, { name: 'asc' }],
      include: {
        _count: { select: { plans: true, overrides: true } },
      },
    });
    return { data: features };
  }

  async create(actor: PlatformAdminActor, dto: CreateFeatureDto) {
    try {
      const feature = await this.prisma.$transaction(async (tx) => {
        const created = await tx.feature.create({
          data: {
            key: dto.key.trim().toLowerCase(),
            name: dto.name,
            description: dto.description,
            group: dto.group,
          },
        });
        await this.audit.recordWith(tx, {
          platformAdminId: actor.id,
          actorEmail: actor.email,
          action: 'FEATURE_CREATED',
          entityType: 'Feature',
          entityId: created.id,
          metadata: { key: created.key, name: created.name },
        });
        return created;
      });
      return { data: feature };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new BadRequestException({
          code: 'FEATURE_KEY_EXISTS',
          message: 'A feature with this key already exists.',
        });
      }
      throw error;
    }
  }

  async update(actor: PlatformAdminActor, id: string, dto: UpdateFeatureDto) {
    const existing = await this.ensureFeature(id);
    try {
      const feature = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.feature.update({
          where: { id },
          data: {
            ...(dto.key !== undefined
              ? { key: dto.key.trim().toLowerCase() }
              : {}),
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.description !== undefined
              ? { description: dto.description }
              : {}),
            ...(dto.group !== undefined ? { group: dto.group } : {}),
          },
        });
        await this.audit.recordWith(tx, {
          platformAdminId: actor.id,
          actorEmail: actor.email,
          action: 'FEATURE_UPDATED',
          entityType: 'Feature',
          entityId: id,
          metadata: {
            from: { key: existing.key, name: existing.name },
            changes: Object.entries(dto)
              .filter(([, value]) => value !== undefined)
              .map(([key]) => key),
          },
        });
        return updated;
      });
      return { data: feature };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new BadRequestException({
          code: 'FEATURE_KEY_EXISTS',
          message: 'A feature with this key already exists.',
        });
      }
      throw error;
    }
  }

  async remove(actor: PlatformAdminActor, id: string) {
    const feature = await this.ensureFeature(id);
    const usage = await this.prisma.feature.findUnique({
      where: { id },
      select: {
        _count: { select: { plans: true, overrides: true } },
      },
    });
    if (usage && (usage._count.plans > 0 || usage._count.overrides > 0)) {
      throw new BadRequestException({
        code: 'FEATURE_IN_USE',
        message:
          'This feature is attached to a plan or an organisation override and cannot be deleted.',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.feature.delete({ where: { id } });
      await this.audit.recordWith(tx, {
        platformAdminId: actor.id,
        actorEmail: actor.email,
        action: 'FEATURE_DELETED',
        entityType: 'Feature',
        entityId: id,
        metadata: { key: feature.key, name: feature.name },
      });
    });
    return { data: { id } };
  }

  private async ensureFeature(id: string) {
    const feature = await this.prisma.feature.findUnique({
      where: { id },
      select: { id: true, key: true, name: true },
    });
    if (!feature) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Feature not found.',
      });
    }
    return feature;
  }
}
