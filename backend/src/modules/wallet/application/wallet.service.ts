import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { PolicyService } from '../../../common/auth/policy.service';
import { sha256 } from '../../../common/crypto/hash';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { OutboxService } from '../../../common/outbox/outbox.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { ScheduledJobs } from '../../../common/queue/scheduled-jobs';
import { BookingFacade } from '../../booking';
import { FraudService } from '../../fraud';
import { entries, formatGiftCardCode, generateReferralCode, normalizeGiftCardCode } from '../domain/ledger';
import { LedgerService } from './ledger.service';

@Injectable()
export class WalletService implements OnModuleInit {
  private readonly logger = new Logger(WalletService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly policy: PolicyService,
    private readonly fraud: FraudService,
    private readonly bookings: BookingFacade,
    private readonly scheduled: ScheduledJobs,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  onModuleInit(): void {
    this.scheduled.register('wallet.verify-ledger', '45 2 * * *', async () => {
      const r = await this.ledger.verifyIntegrity();
      if (!r.ok) this.logger.error(`WALLET LEDGER INTEGRITY FAILURE: ${r.problems.join(' | ')}`);
    });
  }

  async summary(userId: string) {
    return { balancePaise: await this.ledger.balance(userId), currency: 'INR', history: await this.ledger.history(userId) };
  }

  // -- gift cards ------------------------------------------------------------------

  /** Issues cards and returns the plaintext codes ONCE. Only a hash is stored. */
  async issueGiftCards(actor: AuthUser, input: { count: number; amountPaise: number; expiresInDays?: number; purchasedBy?: string }) {
    this.policy.assert(actor, 'refund'); // finance/admin
    if (input.count < 1 || input.count > 500) throw new AppError('VALIDATION_FAILED', 'count must be 1-500');
    if (input.amountPaise < 10_000 || input.amountPaise > 5_000_000) throw new AppError('VALIDATION_FAILED', 'amount must be INR 100 - 50,000');
    const codes: string[] = [];
    await this.prisma.inTransaction(async (tx) => {
      for (let i = 0; i < input.count; i++) {
        const code = formatGiftCardCode(randomBytes(12));
        codes.push(code);
        const card = await tx.giftCard.create({
          data: {
            id: uuid7(),
            codeHash: this.hashCode(code),
            last4: code.slice(-4),
            amountPaise: input.amountPaise,
            purchasedBy: input.purchasedBy,
            expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : undefined,
          },
        });
        await this.ledger.post({ type: 'GIFT_CARD_ISSUE', reference: `giftcard-issue:${card.id}`, description: 'Gift card issued', lines: entries.giftCardIssue(input.amountPaise) }, tx);
      }
      await this.audit.record({ actorId: actor.sub, action: 'wallet.giftcard.issue', entityType: 'gift_card', entityId: 'batch', after: { count: input.count, amountPaise: input.amountPaise } }, tx);
    });
    return { codes, amountPaise: input.amountPaise };
  }

  /** One-shot: the status flip and the ledger credit are the same transaction, so a card can never credit twice. */
  async redeemGiftCard(userId: string, rawCode: string) {
    const code = normalizeGiftCardCode(rawCode);
    if (!code) throw new AppError('WAL_GIFT_CARD_INVALID');
    const card = await this.prisma.giftCard.findUnique({ where: { codeHash: this.hashCode(code) } });
    if (!card || card.status !== 'ACTIVE' || (card.expiresAt && card.expiresAt <= new Date())) throw new AppError('WAL_GIFT_CARD_INVALID');

    await this.prisma.inTransaction(async (tx) => {
      const { count } = await tx.giftCard.updateMany({ where: { id: card.id, status: 'ACTIVE' }, data: { status: 'REDEEMED', redeemedBy: userId, redeemedAt: new Date() } });
      if (count !== 1) throw new AppError('WAL_GIFT_CARD_INVALID');
      await this.ledger.post({ type: 'GIFT_CARD_REDEEM', reference: `giftcard-redeem:${card.id}`, description: `Gift card ending ${card.last4}`, lines: entries.giftCardRedeem(userId, card.amountPaise) }, tx);
      await this.outbox.publish(tx, { name: 'wallet.credited', payload: { userId, amountPaise: card.amountPaise, reason: 'gift_card' }, aggregateType: 'user', aggregateId: userId });
    });
    return { creditedPaise: card.amountPaise, balancePaise: await this.ledger.balance(userId) };
  }

  // -- referrals ---------------------------------------------------------------------

  private async referralCodeFor(userId: string) {
    const existing = await this.prisma.referralCode.findUnique({ where: { userId } });
    if (existing) return existing;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await this.prisma.referralCode.create({ data: { userId, code: generateReferralCode(randomBytes(8)) } });
      } catch (err) {
        if ((err as { code?: string }).code !== 'P2002') throw err;
        // Either a parallel request created this user's code, or the random code collided: re-check, else retry.
        const again = await this.prisma.referralCode.findUnique({ where: { userId } });
        if (again) return again;
      }
    }
    throw new AppError('INTERNAL', 'Could not allocate a referral code');
  }

  async myReferral(userId: string) {
    const row = await this.referralCodeFor(userId);
    const [invited, rewarded] = await Promise.all([
      this.prisma.referral.count({ where: { referrerId: userId } }),
      this.prisma.referral.aggregate({ where: { referrerId: userId, status: 'REWARDED' }, _sum: { rewardPaise: true }, _count: true }),
    ]);
    return { code: row.code, invited, rewardedCount: rewarded._count, earnedPaise: rewarded._sum.rewardPaise ?? 0, rewardPaise: this.cfg.REFERRAL_REWARD_PAISE };
  }

  /** A new customer enters a friend's code. One referrer per customer, never themselves. */
  async applyReferral(refereeId: string, rawCode: string) {
    const code = rawCode.trim().toUpperCase();
    const owner = await this.prisma.referralCode.findUnique({ where: { code } });
    if (!owner) throw new AppError('VALIDATION_FAILED', 'That referral code does not exist');
    if (owner.userId === refereeId) throw new AppError('VALIDATION_FAILED', 'You cannot use your own referral code');
    if (await this.bookings.hasPaidBooking(refereeId)) throw new AppError('VALIDATION_FAILED', 'Referral codes are for first-time customers');
    try {
      await this.prisma.referral.create({ data: { id: uuid7(), referrerId: owner.userId, refereeId, code } });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') throw new AppError('CONFLICT', 'You have already used a referral code');
      throw err;
    }
    return { applied: true };
  }

  /**
   * First completed trip of a referred customer pays the referrer. Held back
   * if the pair shares a device or the booking was flagged by fraud.
   */
  async rewardReferrerFor(refereeId: string, bookingId: string): Promise<'REWARDED' | 'REJECTED' | 'SKIPPED'> {
    const referral = await this.prisma.referral.findUnique({ where: { refereeId } });
    if (!referral || referral.status !== 'PENDING') return 'SKIPPED';

    const decision = await this.fraud.decisionFor(bookingId);
    const sameDevice = await this.fraud.sharesDevice(referral.referrerId, refereeId);
    if (sameDevice || decision === 'REVIEW' || decision === 'BLOCK') {
      await this.prisma.referral.update({ where: { id: referral.id }, data: { status: 'REJECTED', bookingId } });
      this.logger.warn(`referral ${referral.id} rejected (sameDevice=${sameDevice}, fraud=${decision})`);
      return 'REJECTED';
    }

    const reward = this.cfg.REFERRAL_REWARD_PAISE;
    await this.prisma.inTransaction(async (tx) => {
      const { count } = await tx.referral.updateMany({ where: { id: referral.id, status: 'PENDING' }, data: { status: 'REWARDED', rewardPaise: reward, bookingId, rewardedAt: new Date() } });
      if (count !== 1) return; // already rewarded by a concurrent run
      await this.ledger.post({ type: 'REFERRAL_REWARD', reference: `referral:${referral.id}`, description: 'Referral reward', lines: entries.referralReward(referral.referrerId, reward) }, tx);
      await this.outbox.publish(tx, { name: 'wallet.credited', payload: { userId: referral.referrerId, amountPaise: reward, reason: 'referral' }, aggregateType: 'user', aggregateId: referral.referrerId });
    });
    return 'REWARDED';
  }

  // -- admin ---------------------------------------------------------------------------

  async adjust(actor: AuthUser, input: { userId: string; amountPaise: number; direction: 'CREDIT' | 'DEBIT'; reason: string; idempotencyKey: string }) {
    this.policy.assert(actor, 'refund');
    const res = await this.ledger.post({ type: 'ADJUSTMENT', reference: `adjust:${input.idempotencyKey}`, description: input.reason, lines: entries.adjustment(input.userId, input.amountPaise, input.direction) });
    await this.audit.record({ actorId: actor.sub, action: 'wallet.adjust', entityType: 'wallet', entityId: input.userId, after: { direction: input.direction, amountPaise: input.amountPaise, reason: input.reason } });
    return { ...res, balancePaise: await this.ledger.balance(input.userId) };
  }

  private hashCode(code: string): string {
    return sha256(`giftcard|${code}`);
  }
}
