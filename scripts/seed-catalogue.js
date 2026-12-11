require('./load-env');

const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const FEATURES = [
  {
    key: 'inventory.core',
    name: 'Inventory management',
    group: 'Inventory',
    description: 'Products, batches, stock movements and low-stock alerts.',
  },
  {
    key: 'inventory.transfers',
    name: 'Branch transfers',
    group: 'Inventory',
    description: 'Stock transfers between branches with approval.',
  },
  {
    key: 'inventory.imports',
    name: 'Bulk imports',
    group: 'Inventory',
    description: 'Import products and opening stock from spreadsheets.',
  },
  {
    key: 'sales.core',
    name: 'Sales recording',
    group: 'Sales',
    description: 'Record sales against batches and update stock.',
  },
  {
    key: 'reports.daily',
    name: 'Daily reports',
    group: 'Reports',
    description: 'Daily sales and stock summaries by email.',
  },
  {
    key: 'reports.advanced',
    name: 'Advanced reports',
    group: 'Reports',
    description: 'Profit, expiry and performance analytics.',
  },
  {
    key: 'notifications.email',
    name: 'Email notifications',
    group: 'Notifications',
    description: 'Expiry, low-stock and sales notifications by email.',
  },
  {
    key: 'staff.management',
    name: 'Staff management',
    group: 'Administration',
    description: 'Invite staff and control their permissions.',
  },
  {
    key: 'branches.multi',
    name: 'Multiple branches',
    group: 'Administration',
    description: 'Manage more than one branch in a workspace.',
  },
  {
    key: 'api.access',
    name: 'API access',
    group: 'Integrations',
    description: 'Programmatic access to workspace data.',
  },
  {
    key: 'support.priority',
    name: 'Priority support',
    group: 'Support',
    description: 'Faster response targets for support requests.',
  },
];

const PLANS = [
  {
    code: 'STARTER',
    name: 'Starter',
    description: 'For a single pharmacy getting organised.',
    monthlyPrice: 7500,
    yearlyPrice: 75000,
    trialDays: 14,
    sortOrder: 10,
    features: {
      'inventory.core': { enabled: true, limitValue: 500 },
      'sales.core': { enabled: true },
      'reports.daily': { enabled: true },
      'notifications.email': { enabled: true },
      'staff.management': { enabled: true, limitValue: 3 },
      'branches.multi': { enabled: true, limitValue: 1 },
    },
  },
  {
    code: 'GROWTH',
    name: 'Growth',
    description: 'For pharmacies with multiple staff and branches.',
    monthlyPrice: 18000,
    yearlyPrice: 180000,
    trialDays: 14,
    sortOrder: 20,
    features: {
      'inventory.core': { enabled: true, limitValue: 5000 },
      'inventory.transfers': { enabled: true },
      'inventory.imports': { enabled: true },
      'sales.core': { enabled: true },
      'reports.daily': { enabled: true },
      'reports.advanced': { enabled: true },
      'notifications.email': { enabled: true },
      'staff.management': { enabled: true, limitValue: 20 },
      'branches.multi': { enabled: true, limitValue: 5 },
    },
  },
  {
    code: 'ENTERPRISE',
    name: 'Enterprise',
    description: 'For larger groups that need every capability.',
    monthlyPrice: 45000,
    yearlyPrice: 450000,
    trialDays: 30,
    sortOrder: 30,
    features: {
      'inventory.core': { enabled: true, limitValue: null },
      'inventory.transfers': { enabled: true },
      'inventory.imports': { enabled: true },
      'sales.core': { enabled: true },
      'reports.daily': { enabled: true },
      'reports.advanced': { enabled: true },
      'notifications.email': { enabled: true },
      'staff.management': { enabled: true, limitValue: null },
      'branches.multi': { enabled: true, limitValue: null },
      'api.access': { enabled: true },
      'support.priority': { enabled: true },
    },
  },
];

async function main() {
  for (const feature of FEATURES) {
    await prisma.feature.upsert({
      where: { key: feature.key },
      create: feature,
      update: {
        name: feature.name,
        description: feature.description,
        group: feature.group,
      },
    });
  }

  const featureRows = await prisma.feature.findMany();
  const featureByKey = new Map(featureRows.map((row) => [row.key, row]));

  for (const plan of PLANS) {
    const saved = await prisma.plan.upsert({
      where: { code: plan.code },
      create: {
        code: plan.code,
        name: plan.name,
        description: plan.description,
        status: 'ACTIVE',
        currency: 'NGN',
        monthlyPrice: plan.monthlyPrice,
        yearlyPrice: plan.yearlyPrice,
        trialDays: plan.trialDays,
        isPublic: true,
        sortOrder: plan.sortOrder,
      },
      update: {
        name: plan.name,
        description: plan.description,
        status: 'ACTIVE',
        monthlyPrice: plan.monthlyPrice,
        yearlyPrice: plan.yearlyPrice,
        trialDays: plan.trialDays,
        sortOrder: plan.sortOrder,
      },
    });

    await prisma.$transaction(async (tx) => {
      await tx.planFeature.deleteMany({ where: { planId: saved.id } });
      const rows = Object.entries(plan.features)
        .map(([key, value]) => {
          const feature = featureByKey.get(key);
          if (!feature) return null;
          return {
            planId: saved.id,
            featureId: feature.id,
            enabled: value.enabled,
            limitValue: value.limitValue,
          };
        })
        .filter(Boolean);
      if (rows.length > 0) {
        await tx.planFeature.createMany({ data: rows });
      }
    });
  }

  const admin = await prisma.platformAdmin.findFirst({
    where: { status: 'ACTIVE', role: 'SUPER_ADMIN' },
  });
  await prisma.platformAuditLog.create({
    data: {
      platformAdminId: admin?.id ?? null,
      actorEmail: admin ? null : 'cli',
      action: 'CATALOGUE_SEEDED',
      entityType: 'Plan',
      entityId: null,
      metadata: {
        featureCount: FEATURES.length,
        planCount: PLANS.length,
      },
    },
  });

  console.log(
    `Seeded ${FEATURES.length} features and ${PLANS.length} plans (${PLANS.map((plan) => plan.code).join(', ')}).`,
  );
}

main()
  .catch((error) => {
    console.error('Catalogue seed failed.', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
