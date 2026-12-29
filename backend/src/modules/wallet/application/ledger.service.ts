import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';
import { assertBalanced, assertNoOverdraft, deltas, isUserAccount, LedgerError, LedgerLine } from '../domain/ledger';

export interface PostArgs {
  type: 'TOPUP' | 'GIFT_CARD_REDEEM' | 'GIFT_CARD_ISSUE' | 'REFERRAL_REWARD' | 'SPEND' | 'REFUND' | 'ADJUSTMENT' | 'PARTNER_PAYABLE' | 'PARTNER_PAYOUT' | 'LOYALTY_REDEEM' | 'LOYALTY_SPEND' | 'LOYALTY_RETURN' | 'CORPORATE_CHARGE';
  /** Idempotency key for the business action: posting twice with one reference returns the first result. */
  reference: string;
  description?: string;
  lines: LedgerLine[];
}

/**
 * The only writer of ledger_entries. Everything posts through here so the
 * double-entry invariant, overdraft protection and idempotency live in one
 * place. Account rows are locked in code order (no deadlocks) for the life of
 * the surrounding transaction.
 */
@Injectable()
export class LedgerService {
  constructor(private readonly prisma: PrismaService) {}

  async post(args: PostArgs, outerTx?: Tx): Promise<{ transactionId: string; replayed: boolean }> {
    try {
      assertBalanced(args.lines);
    } catch (err) {
      if (err instanceof LedgerError) throw new AppError('VALIDATION_FAILED', err.message);
      throw err;
    }
    const run = (tx: Tx) => this.postInTx(tx, args);
    return outerTx ? run(outerTx) : this.prisma.inTransaction(run);
  }

  private async postInTx(tx: Tx, args: PostArgs): Promise<{ transactionId: string; replayed: boolean }> {
    const existing = await tx.ledgerTransaction.findUnique({ where: { reference: args.reference } });
    if (existing) return { transactionId: existing.id, replayed: true };

    const codes = [...new Set(args.lines.map((l) => l.accountCode))].sort();
    for (const code of codes) {
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO wallet_accounts (id, code, "ownerUserId", currency, "balancePaise", "createdAt")
        VALUES (${uuid7()}::uuid, ${code}, ${isUserAccount(code) ? code.slice(5) : null}::uuid, 'INR', 0, now())
        ON CONFLICT (code) DO NOTHING`);
    }
    const locked = await tx.$queryRaw<Array<{ id: string; code: string; balancePaise: number }>>(Prisma.sql`
      SELECT id::text AS id, code, "balancePaise" FROM wallet_accounts WHERE code = ANY(${codes}) ORDER BY code FOR UPDATE`);
    const byCode = new Map(locked.map((a) => [a.code, a]));

    try {
      assertNoOverdraft(new Map(locked.map((a) => [a.code, a.balancePaise])), args.lines);
    } catch (err) {
      if (err instanceof LedgerError && err.code === 'OVERDRAFT') throw new AppError('WAL_INSUFFICIENT_FUNDS');
      throw err;
    }

    // Re-check the reference now that we hold the locks (a concurrent twin may have won the race).
    const raced = await tx.ledgerTransaction.findUnique({ where: { reference: args.reference } });
    if (raced) return { transactionId: raced.id, replayed: true };

    const transactionId = uuid7();
    await tx.ledgerTransaction.create({ data: { id: transactionId, type: args.type, reference: args.reference, description: args.description } });
    await tx.ledgerEntry.createMany({
      data: args.lines.map((l) => ({ id: uuid7(), transactionId, accountId: byCode.get(l.accountCode)!.id, direction: l.direction, amountPaise: l.amountPaise })),
    });
    for (const [code, delta] of deltas(args.lines)) {
      await tx.walletAccount.update({ where: { id: byCode.get(code)!.id }, data: { balancePaise: { increment: delta } } });
    }
    return { transactionId, replayed: false };
  }

  async balance(userId: string): Promise<number> {
    const a = await this.prisma.walletAccount.findUnique({ where: { code: `user:${userId}` } });
    return a?.balancePaise ?? 0;
  }

  async history(userId: string, limit = 50) {
    const account = await this.prisma.walletAccount.findUnique({ where: { code: `user:${userId}` } });
    if (!account) return [];
    const rows = await this.prisma.ledgerEntry.findMany({
      where: { accountId: account.id },
      include: { transaction: true },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map((e) => ({
      at: e.createdAt,
      type: e.transaction.type,
      description: e.transaction.description,
      amountPaise: e.direction === 'CREDIT' ? e.amountPaise : -e.amountPaise,
    }));
  }

  /**
   * Books must always balance. Checks (1) total debits == total credits across the
   * whole ledger, (2) each transaction balances, (3) every cached balance equals
   * the sum of its entries. Run nightly; any finding is a P1.
   */
  async verifyIntegrity(): Promise<{ ok: boolean; problems: string[] }> {
    const problems: string[] = [];
    const [totals] = await this.prisma.$queryRaw<Array<{ debit: bigint; credit: bigint }>>(Prisma.sql`
      SELECT COALESCE(SUM(CASE WHEN direction = 'DEBIT' THEN "amountPaise" END), 0) AS debit,
             COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN "amountPaise" END), 0) AS credit FROM ledger_entries`);
    if (totals && totals.debit !== totals.credit) problems.push(`ledger out of balance: debits ${totals.debit} != credits ${totals.credit}`);

    const unbalanced = await this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "transactionId"::text AS id FROM ledger_entries GROUP BY "transactionId"
      HAVING SUM(CASE WHEN direction = 'DEBIT' THEN "amountPaise" ELSE -"amountPaise" END) <> 0 LIMIT 20`);
    for (const t of unbalanced) problems.push(`transaction ${t.id} does not balance`);

    const drift = await this.prisma.$queryRaw<Array<{ code: string; cached: number; actual: bigint }>>(Prisma.sql`
      SELECT a.code, a."balancePaise" AS cached,
             COALESCE(SUM(CASE WHEN e.direction = 'CREDIT' THEN e."amountPaise" ELSE -e."amountPaise" END), 0) AS actual
      FROM wallet_accounts a LEFT JOIN ledger_entries e ON e."accountId" = a.id
      GROUP BY a.id, a.code, a."balancePaise"
      HAVING a."balancePaise" <> COALESCE(SUM(CASE WHEN e.direction = 'CREDIT' THEN e."amountPaise" ELSE -e."amountPaise" END), 0) LIMIT 20`);
    for (const d of drift) problems.push(`account ${d.code}: cached ${d.cached} but entries sum to ${d.actual}`);

    const negative = await this.prisma.walletAccount.findMany({ where: { code: { startsWith: 'user:' }, balancePaise: { lt: 0 } }, select: { code: true, balancePaise: true }, take: 20 });
    for (const n of negative) problems.push(`customer wallet ${n.code} is negative (${n.balancePaise})`);
    return { ok: problems.length === 0, problems };
  }
}
