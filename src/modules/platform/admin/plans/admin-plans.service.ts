import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../database/prisma.service';
import type { PlatformAdminActor } from '../platform-admin.types';
import { PlatformAuditService } from '../platform-audit.service';
import {
  CreatePlanDto,
  SetPlanFeaturesDto,
  UpdatePlanDto,
} from '../dto/admin.dto';

@Injectable()
export class AdminPlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
  ) {}

  async findAll() {
    const plans = await this.prisma.plan.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        features: { include: { feature: true } },
        _count: { select: { subscriptions: true } },
      },
    });
    return { data: plans };
  }

  async findOne(id: string) {
    const plan = await this.prisma.plan.findUnique({
      where: { id },
      include: {
        features: { include: { feature: true } },
        subscriptions: {
          orderBy: { createdAt: 'desc' },
          take: 20,
          include: {
            organization: { select: { id: true, name: true, slug: true } },
          },
        },
        _count: { select: { subscriptions: true } },
      },
    });
    if (!plan) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Plan not found.',
      });
    }
    return { data: plan };
  }

  async create(actor: PlatformAdminActor, dto: CreatePlanDto) {
    try {
      const plan = await this.prisma.$transaction(async (tx) => {
        const created = await tx.plan.create({
          data: {
            name: dto.name,
            code: dto.code.trim().toUpperCase(),
            description: dto.description,
            status: dto.status,
            currency: dto.currency?.trim().toUpperCase(),
            monthlyPrice: dto.monthlyPrice,
            yearlyPrice: dto.yearlyPrice,
            trialDays: dto.trialDays,
            isPublic: dto.isPublic,
            sortOrder: dto.sortOrder,
          },
        });
        await this.audit.recordWith(tx, {
          platformAdminId: actor.id,
          actorEmail: actor.email,
          action: 'PLAN_CREATED',
          entityType: 'Plan',
          entityId: created.id,
          metadata: { name: created.name, code: created.code },
        });
        return created;
      });
      return { data: plan };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new BadRequestException({
          code: 'PLAN_CODE_EXISTS',
          message: 'A plan with this code already exists.',
        });
      }
      throw error;
    }
  }

  async update(actor: PlatformAdminActor, id: string, dto: UpdatePlanDto) {
    const existing = await this.ensurePlan(id);
    try {
      const plan = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.plan.update({
          where: { id },
          data: {
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.code !== undefined
              ? { code: dto.code.trim().toUpperCase() }
              : {}),
            ...(dto.description !== undefined
              ? { description: dto.description }
              : {}),
            ...(dto.status !== undefined ? { status: dto.status } : {}),
            ...(dto.currency !== undefined
              ? { currency: dto.currency.trim().toUpperCase() }
              : {}),
            ...(dto.monthlyPrice !== undefined
              ? { monthlyPrice: dto.monthlyPrice }
              : {}),
            ...(dto.yearlyPrice !== undefined
              ? { yearlyPrice: dto.yearlyPrice }
              : {}),
            ...(dto.trialDays !== undefined ? { trialDays: dto.trialDays } : {}),
            ...(dto.isPublic !== undefined ? { isPublic: dto.isPublic } : {}),
            ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          },
        });
        await this.audit.recordWith(tx, {
          platformAdminId: actor.id,
          actorEmail: actor.email,
          action: 'PLAN_UPDATED',
          entityType: 'Plan',
          entityId: id,
          metadata: { from: existing.name, changes: this.changedFields(dto) },
        });
        return updated;
      });
      return { data: plan };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new BadRequestException({
          code: 'PLAN_CODE_EXISTS',
          message: 'A plan with this code already exists.',
        });
      }
      throw error;
    }
  }

  async setFeatures(
    actor: PlatformAdminActor,
    id: string,
    dto: SetPlanFeaturesDto,
  ) {
    await this.ensurePlan(id);
    const featureIds = dto.features.map((feature) => feature.featureId);
    if (new Set(featureIds).size !== featureIds.length) {
      throw new BadRequestException({
        code: 'DUPLICATE_FEATURE',
        message: 'Each feature can only appear once on a plan.',
      });
    }

    const existingFeatures = await this.prisma.feature.count({
      where: { id: { in: featureIds } },
    });
    if (existingFeatures !== featureIds.length) {
      throw new BadRequestException({
        code: 'INVALID_FEATURE',
        message: 'One or more features do not exist.',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.planFeature.deleteMany({ where: { planId: id } });
      if (dto.features.length > 0) {
        await tx.planFeature.createMany({
          data: dto.features.map((feature) => ({
            planId: id,
            featureId: feature.featureId,
            enabled: feature.enabled ?? true,
            limitValue: feature.limitValue ?? null,
            ...(feature.configuration !== undefined &&
            feature.configuration !== null
              ? {
                  configuration:
                    feature.configuration as Prisma.InputJsonValue,
                }
              : {}),
          })),
        });
      }
      await this.audit.recordWith(tx, {
        platformAdminId: actor.id,
        actorEmail: actor.email,
        action: 'PLAN_FEATURES_UPDATED',
        entityType: 'Plan',
        entityId: id,
        metadata: { featureCount: dto.features.length },
      });
    });

    return this.findOne(id);
  }

  private async ensurePlan(id: string) {
    const plan = await this.prisma.plan.findUnique({
      where: { id },
      select: { id: true, name: true },
    });
    if (!plan) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Plan not found.',
      });
    }
    return plan;
  }

  private changedFields(dto: UpdatePlanDto) {
    return Object.entries(dto)
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key);
  }
}
