/**
 * Idempotent bootstrap data:  npm run db:seed
 *
 *  - first SUPER_ADMIN         SEED_ADMIN_EMAIL + SEED_ADMIN_PASSWORD (>= 12 chars); skipped when unset
 *  - baseline pricing rules    one global markup, GST rates (PLACEHOLDERS: confirm with your tax adviser,
 *                              then edit them in the admin console; they are versioned, not overwritten here)
 *
 * Notification templates and the AI copilot's default prompt install themselves on first boot / first use.
 * Safe to run repeatedly: nothing that already exists is changed.
 */
import { PrismaClient } from '@prisma/client';
import { config as loadEnv } from 'dotenv';
import { hashPassword } from '../src/common/crypto/hash';
import { uuid7 } from '../src/common/ids/uuid7';

loadEnv();
const prisma = new PrismaClient();

const EPOCH = new Date('2024-01-01T00:00:00.000Z');

async function seedAdmin(): Promise<void> {
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password) {
    console.log('admin: SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set, skipped');
    return;
  }
  if (password.length < 12) throw new Error('SEED_ADMIN_PASSWORD must be at least 12 characters');
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`admin: ${email} already exists, left unchanged`);
    return;
  }
  await prisma.user.create({
    data: {
      id: uuid7(),
      kind: 'STAFF',
      email,
      name: 'Super Admin',
      roles: ['SUPER_ADMIN'],
      staff: { create: { passwordHash: await hashPassword(password), ipAllowlist: [] } },
    },
  });
  console.log(`admin: created ${email} (enable 2FA at first login)`);
}

async function seedPricing(): Promise<void> {
  if ((await prisma.markupRule.count()) === 0) {
    await prisma.markupRule.create({
      data: { id: uuid7(), name: 'Default service charge', scope: 'GLOBAL', kind: 'PERCENT', valueBps: 800, priority: 0, effectiveFrom: EPOCH },
    });
    console.log('pricing: created default 8% global markup');
  }
  if ((await prisma.taxRule.count()) === 0) {
    // PLACEHOLDER rates. Confirm before going live.
    await prisma.taxRule.createMany({
      data: [
        { id: uuid7(), code: 'GST', name: 'GST - packages (placeholder)', productType: 'PACKAGE', region: 'ALL', rateBps: 500, effectiveFrom: EPOCH },
        { id: uuid7(), code: 'GST', name: 'GST - default (placeholder)', productType: null, region: 'ALL', rateBps: 1800, effectiveFrom: EPOCH },
      ],
    });
    console.log('pricing: created placeholder GST rules (5% packages, 18% other)');
  }
}

async function main(): Promise<void> {
  await seedAdmin();
  await seedPricing();
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
