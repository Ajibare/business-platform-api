require('./load-env');

const bcrypt = require('bcryptjs');
const { PrismaClient } = require('@prisma/client');
const {
  NAME_MAX_LENGTH,
  isEmail,
  normaliseEmail,
  passwordIssues,
} = require('./platform-admin-policy');

const prisma = new PrismaClient();

function readConfig() {
  const name = String(process.env.INITIAL_ADMIN_NAME ?? '').trim();
  const email = normaliseEmail(process.env.INITIAL_ADMIN_EMAIL);
  const password = String(process.env.INITIAL_ADMIN_PASSWORD ?? '');

  const missing = [
    ['INITIAL_ADMIN_NAME', name],
    ['INITIAL_ADMIN_EMAIL', email],
    ['INITIAL_ADMIN_PASSWORD', password],
  ]
    .filter(([, value]) => !value)
    .map(([key]) => key);

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variable${missing.length === 1 ? '' : 's'}: ${missing.join(', ')}. Add them to business-platform-api/.env (see .env.example).`,
    );
  }
  if (name.length > NAME_MAX_LENGTH) {
    throw new Error(`INITIAL_ADMIN_NAME must be at most ${NAME_MAX_LENGTH} characters.`);
  }
  if (!isEmail(email)) {
    throw new Error('INITIAL_ADMIN_EMAIL is not a valid email address.');
  }

  const issues = passwordIssues(password, email, name);
  if (issues.length > 0) {
    throw new Error(`INITIAL_ADMIN_PASSWORD ${issues.join('; ')}.`);
  }

  return { name, email, password };
}

async function main() {
  const { name, email, password } = readConfig();

  const existing = await prisma.user.findUnique({
    where: { email },
    include: { platformAdmin: true },
  });

  if (existing) {
    if (!existing.platformAdmin) {
      throw new Error(
        `An ordinary account already uses ${email}. It was not promoted and no changes were made. Use a different INITIAL_ADMIN_EMAIL.`,
      );
    }

    const problems = [];
    if (existing.platformAdmin.role !== 'SUPER_ADMIN') {
      problems.push(`platform role is ${existing.platformAdmin.role}, not SUPER_ADMIN`);
    }
    if (existing.platformAdmin.status !== 'ACTIVE') {
      problems.push(`platform access is ${existing.platformAdmin.status}`);
    }
    if (existing.status !== 'ACTIVE') {
      problems.push(`user account is ${existing.status}`);
    }
    if (problems.length > 0) {
      throw new Error(
        `A platform administrator already exists for ${email}, but ${problems.join('; ')}. No changes were made. Resolve the account through the administrators console instead.`,
      );
    }

    console.log(`Super Admin already exists for ${email}. No changes were made.`);
    return;
  }

  const passwordHash = await bcrypt.hash(
    password,
    Number(process.env.AUTH_BCRYPT_ROUNDS ?? 12),
  );
  const now = new Date();

  const admin = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        name,
        email,
        passwordHash,
        status: 'ACTIVE',
        emailVerifiedAt: now,
        passwordChangedAt: now,
      },
    });

    const created = await tx.platformAdmin.create({
      data: {
        userId: user.id,
        role: 'SUPER_ADMIN',
        status: 'ACTIVE',
      },
    });

    await tx.platformAuditLog.create({
      data: {
        platformAdminId: created.id,
        actorEmail: email,
        action: 'PLATFORM_ADMIN_SEEDED',
        entityType: 'PlatformAdmin',
        entityId: created.id,
        metadata: { email, role: 'SUPER_ADMIN', source: 'seed' },
      },
    });

    return created;
  });

  console.log(`Provisioned Super Admin: ${email} (${admin.role}).`);
  console.log('Password stored as a bcrypt hash. Sign in at the Admin Portal with the configured email and password.');
}

main()
  .catch((error) => {
    console.error(`Super Admin seed failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
