require('./load-env');

const bcrypt = require('bcryptjs');
const { PrismaClient } = require('@prisma/client');
const { isEmail, normaliseEmail, passwordIssues } = require('./platform-admin-policy');

const prisma = new PrismaClient();

async function main() {
  const email = normaliseEmail(process.env.INITIAL_ADMIN_EMAIL);
  const password = String(process.env.INITIAL_ADMIN_PASSWORD ?? '');

  if (!email || !isEmail(email)) {
    throw new Error('INITIAL_ADMIN_EMAIL must be a valid email address.');
  }
  if (!password) {
    throw new Error('INITIAL_ADMIN_PASSWORD is required.');
  }

  const user = await prisma.user.findUnique({
    where: { email },
    include: { platformAdmin: true },
  });
  if (!user?.platformAdmin) {
    throw new Error(`No platform administrator exists for ${email}. Run the Super Admin seed instead.`);
  }

  const issues = passwordIssues(password, email, user.name);
  if (issues.length > 0) {
    throw new Error(`INITIAL_ADMIN_PASSWORD ${issues.join('; ')}.`);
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
        actorEmail: email,
        action: 'PLATFORM_ADMIN_PASSWORD_RESET',
        entityType: 'PlatformAdmin',
        entityId: user.platformAdmin.id,
        metadata: { email, source: 'cli' },
      },
    });
  });

  console.log(`Password reset for ${email}. Existing platform sessions were revoked.`);
  console.log('The new password was hashed and was not written to logs.');
}

main()
  .catch((error) => {
    console.error(`Admin password reset failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
