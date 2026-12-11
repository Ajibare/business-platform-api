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

const PLATFORM_ROLES = [
  'SUPER_ADMIN',
  'PLATFORM_ADMIN',
  'SUPPORT_ADMIN',
  'BILLING_ADMIN',
  'READ_ONLY_ADMIN',
];

function argument(name) {
  const prefix = `--${name}=`;
  const inline = process.argv.find((value) => value.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0) return process.argv[index + 1];
  return undefined;
}

function flag(name) {
  return process.argv.includes(`--${name}`);
}

async function resetPassword(user, password, source) {
  const issues = passwordIssues(password, user.email, user.name);
  if (issues.length > 0) {
    throw new Error(`Password ${issues.join('; ')}.`);
  }

  const passwordHash = await bcrypt.hash(
    password,
    Number(process.env.AUTH_BCRYPT_ROUNDS ?? 12),
  );
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        passwordChangedAt: now,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });
    await tx.authSession.updateMany({
      where: { userId: user.id, scope: 'PLATFORM', revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.platformAdminOtp.deleteMany({
      where: { platformAdminId: user.platformAdmin.id, consumedAt: null },
    });
    await tx.platformAuditLog.create({
      data: {
        platformAdminId: user.platformAdmin.id,
        actorEmail: user.email,
        action: 'PLATFORM_ADMIN_PASSWORD_RESET',
        entityType: 'PlatformAdmin',
        entityId: user.platformAdmin.id,
        metadata: { email: user.email, source },
      },
    });
  });

  console.log(`Password reset for ${user.email}. Existing platform sessions were revoked.`);
}

async function main() {
  const email = normaliseEmail(argument('email') ?? process.env.INITIAL_ADMIN_EMAIL);
  const password = argument('password') ?? process.env.INITIAL_ADMIN_PASSWORD;
  const name = String(
    argument('name') ?? process.env.INITIAL_ADMIN_NAME ?? 'Platform Administrator',
  ).trim();
  const requestedRole = argument('role') ?? process.env.ADMIN_ROLE;
  const role = requestedRole ? String(requestedRole).toUpperCase() : undefined;

  if (!email || !isEmail(email)) {
    throw new Error(
      'Provide a valid email: npm run admin:provision -- --email=you@example.com --password="..." [--name="Your Name"] [--role=SUPER_ADMIN]',
    );
  }
  if (role && !PLATFORM_ROLES.includes(role)) {
    throw new Error(`Unknown platform role: ${role}`);
  }
  if (name.length > NAME_MAX_LENGTH) {
    throw new Error(`Name must be at most ${NAME_MAX_LENGTH} characters.`);
  }

  const existing = await prisma.user.findUnique({
    where: { email },
    include: { platformAdmin: true },
  });

  if (existing && !existing.platformAdmin) {
    throw new Error(
      `An ordinary account already uses ${email}. This script never promotes a customer to platform administrator.`,
    );
  }

  if (existing?.platformAdmin) {
    if (flag('reset-password')) {
      if (!password) {
        throw new Error('A password is required with --reset-password.');
      }
      await resetPassword(existing, password, 'cli');
    }

    if (role && role !== existing.platformAdmin.role) {
      await prisma.platformAdmin.update({
        where: { id: existing.platformAdmin.id },
        data: { role },
      });
      await prisma.platformAuditLog.create({
        data: {
          platformAdminId: existing.platformAdmin.id,
          actorEmail: email,
          action: 'PLATFORM_ADMIN_ROLE_CHANGED',
          entityType: 'PlatformAdmin',
          entityId: existing.platformAdmin.id,
          metadata: {
            email,
            from: existing.platformAdmin.role,
            to: role,
            source: 'cli',
          },
        },
      });
      console.log(`Platform role for ${email} changed to ${role}.`);
    }

    if (!flag('reset-password') && (!role || role === existing.platformAdmin.role)) {
      console.log(
        `Platform administrator already exists for ${email} (${existing.platformAdmin.role}). No changes were made.`,
      );
    }
    return;
  }

  if (!password) {
    throw new Error('A password is required to create this administrator.');
  }
  const issues = passwordIssues(password, email, name);
  if (issues.length > 0) {
    throw new Error(`Password ${issues.join('; ')}.`);
  }

  const passwordHash = await bcrypt.hash(
    password,
    Number(process.env.AUTH_BCRYPT_ROUNDS ?? 12),
  );
  const now = new Date();
  const effectiveRole = role ?? 'SUPER_ADMIN';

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
      data: { userId: user.id, role: effectiveRole, status: 'ACTIVE' },
    });

    await tx.platformAuditLog.create({
      data: {
        platformAdminId: created.id,
        actorEmail: email,
        action: 'PLATFORM_ADMIN_PROVISIONED',
        entityType: 'PlatformAdmin',
        entityId: created.id,
        metadata: { email, role: effectiveRole, source: 'cli' },
      },
    });

    return created;
  });

  console.log(`Provisioned platform administrator: ${email} (${admin.role}).`);
  console.log('The password was hashed and was not written to logs.');
}

main()
  .catch((error) => {
    console.error(`Provisioning failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
