import { Injectable } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService, Tx } from '../../../common/prisma/prisma.service';

export type LedgerType = 'TOPUP' | 'EARNING' | 'CLAWBACK' | 'SUBSCRIPTION' | 'PAYOUT' | 'PAYOUT_REVERSAL' | 'ADJUSTMENT';

export interface Posting {
  tenantId: string;
  type: LedgerType;
  /** Signed paise: + adds to the wallet, - spends. Never zero. */
  amountPaise: number;
  /** Idempotency key: posting the same reference twice changes nothing the second time. */
  reference: string;
  bookingId?: string;
  invoiceId?: string;
  note?: string;
  createdBy?: string;
  /**
   * For money the tenant already owes (a clawback, a staff adjustment): applied even when it takes the balance below
   * the credit limit. Voluntary debits leave this off and are refused instead.
   */
  allowOverdraw?: boolean;
}

export interface PostResult {
  /** false = this reference was already posted; nothing changed. */
  applied: boolean;
  balancePaise: number;
}

/** BigInt -> number for JSON. Wallet totals stay far below 2^53 paise (90 trillion rupees). */
export const num = (v: bigint | number): number => {
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new Error('amount too large');
  return n;
};

/**
 * The only writer of tenant money. A wallet row is locked per tenant, the reference is checked under that lock, the
 * balance moves, and an immutable ledger row records it - all in one transaction. A voluntary debit that would take the
 * balance below the credit the platform extended is refused; clawbacks and staff adjustments may overdraw.
 */
@Injectable()
export class LedgerService {
  constructor(private readonly prisma: PrismaService) {}

  /** Joins the caller's transaction when given one, otherwise runs its own. */
  post(p: Posting, tx?: Tx): Promise<PostResult> {
    if (!Number.isSafeInteger(p.amountPaise) || p.amountPaise === 0) throw new AppError('VALIDATION_FAILED', 'Amount must be a non-zero whole number of paise');
    return tx ? this.apply(tx, p) : this.prisma.inTransaction((t) => this.apply(t, p));
  }

  private async apply(tx: Tx, p: Posting): Promise<PostResult> {
    await tx.$executeRaw`INSERT INTO tenant_wallets ("tenantId", "balancePaise", "creditLimitPaise", "updatedAt") VALUES (${p.tenantId}::uuid, 0, 0, now()) ON CONFLICT ("tenantId") DO NOTHING`;
    // Serialises every posting for this tenant; the reference check below is therefore race-free.
    const [w] = await tx.$queryRaw<Array<{ balance: bigint; credit: bigint }>>`SELECT "balancePaise" AS balance, "creditLimitPaise" AS credit FROM tenant_wallets WHERE "tenantId" = ${p.tenantId}::uuid FOR UPDATE`;
    const dup = await tx.tenantLedgerEntry.findUnique({ where: { reference: p.reference }, select: { tenantId: true } });
    if (dup) {
      if (dup.tenantId !== p.tenantId) throw new AppError('CONFLICT', 'Reference already used');
      return { applied: false, balancePaise: num(w!.balance) };
    }
    const next = w!.balance + BigInt(p.amountPaise);
    if (!p.allowOverdraw && p.amountPaise < 0 && next < -w!.credit) throw new AppError('CONFLICT', 'Insufficient wallet balance');
    await tx.$executeRaw`UPDATE tenant_wallets SET "balancePaise" = ${next}, "updatedAt" = now() WHERE "tenantId" = ${p.tenantId}::uuid`;
    await tx.tenantLedgerEntry.create({
      data: { id: uuid7(), tenantId: p.tenantId, type: p.type, amountPaise: BigInt(p.amountPaise), balanceAfter: next, reference: p.reference, bookingId: p.bookingId, invoiceId: p.invoiceId, note: p.note, createdBy: p.createdBy },
    });
    return { applied: true, balancePaise: num(next) };
  }

  async wallet(tenantId: string) {
    const w = await this.prisma.tenantWallet.findUnique({ where: { tenantId } });
    const balance = num(w?.balancePaise ?? 0n);
    const credit = num(w?.creditLimitPaise ?? 0n);
    return { balancePaise: balance, creditLimitPaise: credit, availablePaise: balance + credit };
  }

  async setCreditLimit(tenantId: string, creditLimitPaise: number): Promise<void> {
    if (!Number.isSafeInteger(creditLimitPaise) || creditLimitPaise < 0) throw new AppError('VALIDATION_FAILED', 'Credit limit must be zero or more');
    await this.prisma.inTransaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO tenant_wallets ("tenantId", "balancePaise", "creditLimitPaise", "updatedAt") VALUES (${tenantId}::uuid, 0, 0, now()) ON CONFLICT ("tenantId") DO NOTHING`;
      const [w] = await tx.$queryRaw<Array<{ balance: bigint }>>`SELECT "balancePaise" AS balance FROM tenant_wallets WHERE "tenantId" = ${tenantId}::uuid FOR UPDATE`;
      if (w!.balance < -BigInt(creditLimitPaise)) throw new AppError('CONFLICT', 'The wallet is already further overdrawn than that limit');
      await tx.$executeRaw`UPDATE tenant_wallets SET "creditLimitPaise" = ${BigInt(creditLimitPaise)}, "updatedAt" = now() WHERE "tenantId" = ${tenantId}::uuid`;
    });
  }

  async ledger(tenantId: string, q: { page?: number; pageSize?: number } = {}) {
    const pageSize = Math.min(Math.max(q.pageSize ?? 25, 1), 100);
    const skip = (Math.max(q.page ?? 1, 1) - 1) * pageSize;
    const [rows, total] = await Promise.all([
      this.prisma.tenantLedgerEntry.findMany({ where: { tenantId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: pageSize }),
      this.prisma.tenantLedgerEntry.count({ where: { tenantId } }),
    ]);
    return { items: rows.map((r) => ({ id: r.id, type: r.type, amountPaise: num(r.amountPaise), balanceAfter: num(r.balanceAfter), reference: r.reference, bookingId: r.bookingId, note: r.note, createdAt: r.createdAt })), total, page: skip / pageSize + 1, pageSize };
  }

  /**
   * Proves the stored balance against the history: wallet.balance must equal the sum of all entries, and equal the last
   * entry's running balance. Anything else means money moved outside the ledger.
   */
  async reconcile(tenantId?: string) {
    const rows = await this.prisma.$queryRaw<Array<{ tenantId: string; balance: bigint; ledgerSum: bigint; lastBalanceAfter: bigint | null }>>`
      SELECT w."tenantId", w."balancePaise" AS balance,
             COALESCE((SELECT SUM(e."amountPaise") FROM tenant_ledger_entries e WHERE e."tenantId" = w."tenantId"), 0)::bigint AS "ledgerSum",
             (SELECT e."balanceAfter" FROM tenant_ledger_entries e WHERE e."tenantId" = w."tenantId" ORDER BY e."createdAt" DESC, e.id DESC LIMIT 1) AS "lastBalanceAfter"
      FROM tenant_wallets w
      WHERE (${tenantId ?? null}::uuid IS NULL OR w."tenantId" = ${tenantId ?? null}::uuid)`;
    const mismatches = rows.filter((r) => r.balance !== r.ledgerSum || (r.lastBalanceAfter !== null && r.lastBalanceAfter !== r.balance));
    return { checked: rows.length, mismatches: mismatches.map((m) => ({ tenantId: m.tenantId, walletPaise: num(m.balance), ledgerSumPaise: num(m.ledgerSum), lastBalanceAfterPaise: m.lastBalanceAfter === null ? null : num(m.lastBalanceAfter) })) };
  }
}
