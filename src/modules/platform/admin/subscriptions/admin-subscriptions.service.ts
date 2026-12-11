import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../../../../database/prisma.service';
import type { PlatformAdminActor } from '../platform-admin.types';
import { PlatformAuditService } from '../platform-audit.service';
import { paginated, pagination } from '../admin-pagination';
import {
  CancelSubscriptionDto,
  CreateSubscriptionDto,
  SetOrganisationFeatureDto,
  SubscriptionListQueryDto,
  UpdateSubscriptionDto,
} from '../dto/admin.dto';

@Injectable()
export class AdminSubscriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
  ) {}

  async findAll(query: SubscriptionListQueryDto) {
    const { page, limit, skip, take } = pagination(query);
    const where: Prisma.SubscriptionWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.organizationId
        ? { organizationId: query.organizationId }
        : {}),
      ...(query.planId ? { planId: query.planId } : {}),
      ...(query.search
        ? {
            OR: [
              {
                organization: {
                  name: { contains: query.search, mode: 'insensitive' },
                },
              },
              { plan: { name: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [total, subscriptions] = await Promise.all([
      this.prisma.subscription.count({ where }),
      this.prisma.subscription.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: {
          organization: { select: { id: true, name: true, slug: true } },
          plan: { select: { id: true, name: true, code: true } },
        },
      }),
    ]);

    return paginated(subscriptions, total, page, limit);
  }

  async findOne(id: string) {
    const subscription = await this.prisma.subscription.findUnique({
      where: { id },
      include: {
        organization: { select: { id: true, name: true, slug: true } },
        plan: true,
      },
    });
    if (!subscription) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Subscription not found.',
      });
    }
    return { data: subscription };
  }

  async create(actor: PlatformAdminActor, dto: CreateSubscriptionDto) {
    await this.ensureOrganisation(dto.organizationId);
    if (dto.planId) await this.ensurePlan(dto.planId);

    const subscription = await this.prisma.$transaction(async (tx) => {
      const created = await tx.subscription.create({
        data: {
          organizationId: dto.organizationId,
          planId: dto.planId ?? null,
          status: dto.status,
          billingInterval: dto.billingInterval,
          currency: dto.currency?.trim().toUpperCase(),
          amount: dto.amount,
          startedAt: dto.startedAt ? new Date(dto.startedAt) : undefined,
          currentPeriodStart: dto.currentPeriodStart
            ? new Date(dto.currentPeriodStart)
            : null,
          currentPeriodEnd: dto.currentPeriodEnd
            ? new Date(dto.currentPeriodEnd)
            : null,
          trialEndsAt: dto.trialEndsAt ? new Date(dto.trialEndsAt) : null,
          notes: dto.notes,
          createdById: actor.id,
        },
      });
      await this.audit.recordWith(tx, {
        platformAdminId: actor.id,
        actorEmail: actor.email,
        action: 'SUBSCRIPTION_CREATED',
        entityType: 'Subscription',
        entityId: created.id,
        metadata: {
          organizationId: created.organizationId,
          planId: created.planId,
          status: created.status,
        },
      });
      return created;
    });

    return this.findOne(subscription.id);
  }

  async update(
    actor: PlatformAdminActor,
    id: string,
    dto: UpdateSubscriptionDto,
  ) {
    const existing = await this.ensureSubscription(id);
    if (dto.planId) await this.ensurePlan(dto.planId);

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.subscription.update({
        where: { id },
        data: {
          ...(dto.planId !== undefined ? { planId: dto.planId } : {}),
          ...(dto.status !== undefined
            ? {
                status: dto.status,
                ...(dto.status === SubscriptionStatus.CANCELLED &&
                existing.status !== SubscriptionStatus.CANCELLED
                  ? { cancelledAt: now }
                  : {}),
                ...(dto.status !== SubscriptionStatus.CANCELLED
                  ? { cancelledAt: null }
                  : {}),
              }
            : {}),
          ...(dto.billingInterval !== undefined
            ? { billingInterval: dto.billingInterval }
            : {}),
          ...(dto.currency !== undefined
            ? { currency: dto.currency.trim().toUpperCase() }
            : {}),
          ...(dto.amount !== undefined ? { amount: dto.amount } : {}),
          ...(dto.currentPeriodStart !== undefined
            ? {
                currentPeriodStart: dto.currentPeriodStart
                  ? new Date(dto.currentPeriodStart)
                  : null,
              }
            : {}),
          ...(dto.currentPeriodEnd !== undefined
            ? {
                currentPeriodEnd: dto.currentPeriodEnd
                  ? new Date(dto.currentPeriodEnd)
                  : null,
              }
            : {}),
          ...(dto.trialEndsAt !== undefined
            ? {
                trialEndsAt: dto.trialEndsAt
                  ? new Date(dto.trialEndsAt)
                  : null,
              }
            : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        },
      });
      await this.audit.recordWith(tx, {
        platformAdminId: actor.id,
        actorEmail: actor.email,
        action: 'SUBSCRIPTION_UPDATED',
        entityType: 'Subscription',
        entityId: id,
        metadata: {
          organizationId: existing.organizationId,
          from: { status: existing.status, planId: existing.planId },
          changes: Object.entries(dto)
            .filter(([, value]) => value !== undefined)
            .map(([key]) => key),
        },
      });
    });

    return this.findOne(id);
  }

  async cancel(
    actor: PlatformAdminActor,
    id: string,
    dto: CancelSubscriptionDto,
  ) {
    const subscription = await this.ensureSubscription(id);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.subscription.update({
        where: { id },
        data: {
          status: SubscriptionStatus.CANCELLED,
          cancelledAt: now,
          notes: dto.reason
            ? [subscription.notes, dto.reason].filter(Boolean).join('\n')
            : subscription.notes,
        },
      });
      await this.audit.recordWith(tx, {
        platformAdminId: actor.id,
        actorEmail: actor.email,
        action: 'SUBSCRIPTION_CANCELLED',
        entityType: 'Subscription',
        entityId: id,
        metadata: {
          organizationId: subscription.organizationId,
          reason: dto.reason ?? null,
        },
      });
    });
    return this.findOne(id);
  }

  async setOrganisationFeature(
    actor: PlatformAdminActor,
    organizationId: string,
    featureId: string,
    dto: SetOrganisationFeatureDto,
  ) {
    await this.ensureOrganisation(organizationId);
    const feature = await this.prisma.feature.findUnique({
      where: { id: featureId },
      select: { id: true, key: true, name: true },
    });
    if (!feature) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Feature not found.',
      });
    }

    const override = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.organisationFeatureOverride.upsert({
        where: {
          organizationId_featureId: { organizationId, featureId },
        },
        create: {
          organizationId,
          featureId,
          enabled: dto.enabled,
          limitValue: dto.limitValue ?? null,
          note: dto.note,
        },
        update: {
          enabled: dto.enabled,
          limitValue: dto.limitValue ?? null,
          note: dto.note,
        },
        include: { feature: true },
      });
      await this.audit.recordWith(tx, {
        platformAdminId: actor.id,
        actorEmail: actor.email,
        action: 'ORGANISATION_FEATURE_OVERRIDE_SET',
        entityType: 'OrganisationFeatureOverride',
        entityId: `${organizationId}:${featureId}`,
        metadata: {
          organizationId,
          featureId,
          featureKey: feature.key,
          enabled: dto.enabled,
          limitValue: dto.limitValue ?? null,
        },
      });
      return saved;
    });

    return { data: override };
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
    return organisation;
  }

  private async ensurePlan(id: string) {
    const plan = await this.prisma.plan.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!plan) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Plan not found.',
      });
    }
    return plan;
  }

  private async ensureSubscription(id: string) {
    const subscription = await this.prisma.subscription.findUnique({
      where: { id },
      select: {
        id: true,
        organizationId: true,
        planId: true,
        status: true,
        notes: true,
      },
    });
    if (!subscription) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Subscription not found.',
      });
    }
    return subscription;
  }
}
