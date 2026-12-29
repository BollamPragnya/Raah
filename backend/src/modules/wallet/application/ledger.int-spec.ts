import { randomUUID } from 'node:crypto';
import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { createPrisma } from '../../../testing/integration-env';
import { entries, userAccount } from '../domain/ledger';
import { LedgerService } from './ledger.service';

describe('LedgerService (PostgreSQL)', () => {
  let prisma: PrismaService;
  let ledger: LedgerService;

  beforeAll(async () => {
    prisma = await createPrisma();
    ledger = new LedgerService(prisma);
  });
  afterAll(async () => prisma.$disconnect());

  const credit = (userId: string, amount: number, ref: string = randomUUID()) =>
    ledger.post({ type: 'GIFT_CARD_REDEEM', reference: ref, lines: entries.giftCardRedeem(userId, amount) });

  it('credits a wallet, keeps the books balanced and reports history', async () => {
    const u = randomUUID();
    await credit(u, 50_000);
    await ledger.post({ type: 'SPEND', reference: randomUUID(), lines: entries.spend(u, 20_000) });
    expect(await ledger.balance(u)).toBe(30_000);
    expect((await ledger.history(u)).map((h) => h.amountPaise)).toEqual([-20_000, 50_000]);
    expect(await ledger.verifyIntegrity()).toEqual({ ok: true, problems: [] });
  });

  it('is idempotent on the business reference', async () => {
    const u = randomUUID();
    const ref = `ref-${randomUUID()}`;
    const first = await credit(u, 10_000, ref);
    const second = await credit(u, 10_000, ref);
    expect(second).toEqual({ transactionId: first.transactionId, replayed: true });
    expect(await ledger.balance(u)).toBe(10_000);
  });

  it('applies exactly one of many concurrent identical posts', async () => {
    const u = randomUUID();
    const ref = `race-${randomUUID()}`;
    const results = await Promise.all(Array.from({ length: 10 }, () => credit(u, 5_000, ref)));
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(await ledger.balance(u)).toBe(5_000);
  });

  it('refuses to overdraw a customer wallet, even under concurrent spends', async () => {
    const u = randomUUID();
    await credit(u, 10_000);
    const spends = await Promise.allSettled(Array.from({ length: 5 }, () => ledger.post({ type: 'SPEND', reference: randomUUID(), lines: entries.spend(u, 4_000) })));
    expect(spends.filter((s) => s.status === 'fulfilled')).toHaveLength(2); // 10,000 only covers two 4,000 spends
    const rejected = spends.filter((s): s is PromiseRejectedResult => s.status === 'rejected');
    expect(rejected.every((r) => r.reason instanceof AppError && r.reason.code === 'WAL_INSUFFICIENT_FUNDS')).toBe(true);
    expect(await ledger.balance(u)).toBe(2_000);
  });

  it('rolls everything back when a later posting in the same transaction fails', async () => {
    const u = randomUUID();
    await expect(
      prisma.inTransaction(async (tx) => {
        await ledger.post({ type: 'GIFT_CARD_REDEEM', reference: randomUUID(), lines: entries.giftCardRedeem(u, 7_000) }, tx);
        await ledger.post({ type: 'SPEND', reference: randomUUID(), lines: entries.spend(u, 99_000) }, tx); // overdraft
      }),
    ).rejects.toBeInstanceOf(AppError);
    expect(await ledger.balance(u)).toBe(0);
    // Even the account row created by the first posting was rolled back.
    expect(await prisma.walletAccount.findUnique({ where: { code: userAccount(u) } })).toBeNull();
  });

  it('rejects an unbalanced transaction before touching the database', async () => {
    const u = randomUUID();
    await expect(
      ledger.post({ type: 'ADJUSTMENT', reference: randomUUID(), lines: [{ accountCode: userAccount(u), direction: 'CREDIT', amountPaise: 100 }, { accountCode: 'system:adjustments', direction: 'DEBIT', amountPaise: 99 }] }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await prisma.walletAccount.findUnique({ where: { code: userAccount(u) } })).toBeNull();
  });

  it('detects a tampered cached balance', async () => {
    const u = randomUUID();
    await credit(u, 1_000);
    await prisma.walletAccount.update({ where: { code: userAccount(u) }, data: { balancePaise: 999_999 } }); // simulated corruption
    const r = await ledger.verifyIntegrity();
    expect(r.ok).toBe(false);
    expect(r.problems.join('|')).toContain(userAccount(u));
    await prisma.walletAccount.update({ where: { code: userAccount(u) }, data: { balancePaise: 1_000 } }); // repair for other tests
  });
});
