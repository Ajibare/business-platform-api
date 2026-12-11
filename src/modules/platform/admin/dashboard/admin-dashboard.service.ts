import { Injectable } from '@nestjs/common';
import {
  AnnouncementStatus,
  OrganizationStatus,
  SubscriptionStatus,
  SupportTicketStatus,
  UserStatus,
} from '@prisma/client';
import { PrismaService } from '../../../../database/prisma.service';

const BILLABLE_STATUSES: SubscriptionStatus[] = [
  SubscriptionStatus.TRIALING,
  SubscriptionStatus.ACTIVE,
  SubscriptionStatus.PAST_DUE,
];

@Injectable()
export class AdminDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getDashboard() {
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [
      organisationTotal,
      organisationStatuses,
      userTotal,
      userStatuses,
      membershipTotal,
      subscriptions,
      openTickets,
      publishedAnnouncements,
      recentOrganisations,
      recentAudit,
      plans,
    ] = await Promise.all([
      this.prisma.organization.count(),
      this.prisma.organization.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.user.count(),
      this.prisma.user.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.membership.count({ where: { active: true } }),
      this.prisma.subscription.findMany({
        where: { status: { in: BILLABLE_STATUSES } },
        select: { amount: true, billingInterval: true, status: true },
      }),
      this.prisma.supportTicket.count({
        where: {
          status: {
            in: [
              SupportTicketStatus.OPEN,
              SupportTicketStatus.IN_PROGRESS,
              SupportTicketStatus.WAITING_ON_CUSTOMER,
            ],
          },
        },
      }),
      this.prisma.announcement.count({
        where: { status: AnnouncementStatus.PUBLISHED },
      }),
      this.prisma.organization.findMany({
        orderBy: { createdAt: 'desc' },
        take: 6,
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          createdAt: true,
          _count: { select: { memberships: true, products: true } },
        },
      }),
      this.prisma.platformAuditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          actorEmail: true,
          createdAt: true,
        },
      }),
      this.prisma.plan.findMany({
        where: { status: 'ACTIVE' },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: {
          id: true,
          name: true,
          code: true,
          monthlyPrice: true,
          yearlyPrice: true,
          _count: { select: { subscriptions: true } },
        },
      }),
    ]);

    const organisationByStatus = Object.fromEntries(
      Object.values(OrganizationStatus).map((status) => [
        status,
        organisationStatuses.find((row) => row.status === status)?._count._all ?? 0,
      ]),
    );
    const userByStatus = Object.fromEntries(
      Object.values(UserStatus).map((status) => [
        status,
        userStatuses.find((row) => row.status === status)?._count._all ?? 0,
      ]),
    );

    let mrr = 0;
    let activeSubscriptions = 0;
    for (const subscription of subscriptions) {
      if (!subscription.amount) continue;
      const amount = Number(subscription.amount);
      mrr +=
        subscription.billingInterval === 'YEARLY' ? amount / 12 : amount;
      activeSubscriptions += 1;
    }

    const newOrganisations = await this.prisma.organization.count({
      where: { createdAt: { gte: thirtyDaysAgo } },
    });
    const newUsers = await this.prisma.user.count({
      where: { createdAt: { gte: thirtyDaysAgo } },
    });

    return {
      data: {
        totals: {
          organisations: organisationTotal,
          users: userTotal,
          memberships: membershipTotal,
          activeSubscriptions,
          openTickets,
          publishedAnnouncements,
          monthlyRecurringValue: Math.round(mrr * 100) / 100,
          newOrganisationsLast30Days: newOrganisations,
          newUsersLast30Days: newUsers,
        },
        organisationsByStatus: organisationByStatus,
        usersByStatus: userByStatus,
        planMix: plans.map((plan) => ({
          id: plan.id,
          name: plan.name,
          code: plan.code,
          monthlyPrice: plan.monthlyPrice ? Number(plan.monthlyPrice) : null,
          yearlyPrice: plan.yearlyPrice ? Number(plan.yearlyPrice) : null,
          subscriptions: plan._count.subscriptions,
        })),
        recentOrganisations,
        recentAudit,
      },
    };
  }

  async getAnalytics() {
    const dashboard = await this.getDashboard();
    const now = new Date();
    const periods = await Promise.all(
      [0, 1, 2].map(async (offset) => {
        const end = new Date(now.getTime() - offset * 30 * 24 * 60 * 60 * 1000);
        const start = new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);
        return {
          label: offset === 0 ? 'Last 30 days' : `${offset * 30}–${offset * 30 + 30} days ago`,
          organisations: await this.prisma.organization.count({
            where: { createdAt: { gte: start, lt: end } },
          }),
          users: await this.prisma.user.count({
            where: { createdAt: { gte: start, lt: end } },
          }),
          subscriptions: await this.prisma.subscription.count({
            where: { createdAt: { gte: start, lt: end } },
          }),
        };
      }),
    );

    return {
      data: {
        ...dashboard.data,
        periods,
        expenseProviders: [] as string[],
        paymentIntegration: 'records-only',
      },
    };
  }
}
