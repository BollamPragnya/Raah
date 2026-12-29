import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../config/app.config';
import { hashWithSalt, randomDigits, randomToken, safeEqual } from '../../../common/crypto/hash';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { QueueService } from '../../../common/queue/queue.service';
import { QUEUES } from '../../../common/queue/queues';
import { NotificationJob } from '../../../common/queue/jobs';
import { decideOtp } from '../domain/otp.policy';
import { normalizePhone } from '../domain/phone';

export interface OtpRequestResult {
  phone: string;
  expiresInSeconds: number;
  /** Only populated when OTP_DEV_ECHO=true outside production. */
  devCode?: string;
}

@Injectable()
export class OtpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** Issues a 6-digit OTP, stored only as a per-request salted hash. */
  async request(rawPhone: string, ip?: string): Promise<OtpRequestResult> {
    const phone = normalizePhone(rawPhone);
    if (!phone) throw new AppError('VALIDATION_FAILED', 'Enter a valid mobile number');

    const recent = await this.prisma.otpAttempt.findFirst({
      where: { phone, lockedUntil: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (recent?.lockedUntil) throw new AppError('AUTH_OTP_LOCKED', undefined, { lockedUntil: recent.lockedUntil });

    const code = randomDigits(6);
    const salt = randomToken(16);
    const expiresAt = new Date(Date.now() + this.cfg.OTP_TTL_SECONDS * 1000);

    await this.prisma.$transaction([
      // Only the newest code is valid.
      this.prisma.otpAttempt.updateMany({ where: { phone, consumedAt: null }, data: { consumedAt: new Date() } }),
      this.prisma.otpAttempt.create({
        data: {
          id: uuid7(),
          phone,
          salt,
          codeHash: hashWithSalt(code, salt),
          maxAttempts: this.cfg.OTP_MAX_ATTEMPTS,
          expiresAt,
          ip,
        },
      }),
    ]);

    // WhatsApp first when it is live; SMS takes over if WhatsApp rejects the number.
    const whatsapp = this.whatsappLive();
    const job: NotificationJob = {
      kind: 'direct',
      channel: whatsapp ? 'WHATSAPP' : 'SMS',
      ...(whatsapp ? { fallbackChannel: 'SMS' as const } : {}),
      to: phone,
      templateKey: 'auth.otp',
      data: { code, minutes: Math.round(this.cfg.OTP_TTL_SECONDS / 60) },
      critical: true,
    };
    await this.queues.add(QUEUES.NOTIFICATIONS, 'auth.otp', job, { attempts: 3 });

    return {
      phone,
      expiresInSeconds: this.cfg.OTP_TTL_SECONDS,
      ...(this.echoCode() ? { devCode: code } : {}),
    };
  }

  /**
   * The code is returned in the response in development, when OTP_DEMO_ECHO is set, and in production while
   * neither WhatsApp nor SMS can deliver it. Making either one live turns the echo off by itself.
   */
  private echoCode(): boolean {
    const { OTP_DEV_ECHO, OTP_DEMO_ECHO, SMS_PROVIDER, isProduction } = this.cfg;
    return (OTP_DEV_ECHO && !isProduction && !this.whatsappLive()) || OTP_DEMO_ECHO || (SMS_PROVIDER === 'log' && !this.whatsappLive());
  }

  private whatsappLive(): boolean {
    const { WHATSAPP_PROVIDER, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_API_TOKEN } = this.cfg;
    return WHATSAPP_PROVIDER === 'baileys' || (WHATSAPP_PROVIDER === 'cloud' && !!WHATSAPP_PHONE_NUMBER_ID && !!WHATSAPP_API_TOKEN);
  }

  /** Validates the code; throws AUTH_OTP_INVALID / AUTH_OTP_LOCKED. Returns the E.164 phone. */
  async verify(rawPhone: string, code: string): Promise<string> {
    const phone = normalizePhone(rawPhone);
    if (!phone) throw new AppError('VALIDATION_FAILED', 'Enter a valid mobile number');

    const record = await this.prisma.otpAttempt.findFirst({
      where: { phone },
      orderBy: { createdAt: 'desc' },
    });
    if (!record) throw new AppError('AUTH_OTP_INVALID');

    const now = new Date();
    const decision = decideOtp(
      {
        codeMatches: safeEqual(hashWithSalt(code, record.salt), record.codeHash),
        attempts: record.attempts,
        maxAttempts: record.maxAttempts,
        expiresAt: record.expiresAt,
        consumedAt: record.consumedAt,
        lockedUntil: record.lockedUntil,
      },
      now,
      this.cfg.OTP_LOCKOUT_MINUTES,
    );

    switch (decision.outcome) {
      case 'locked':
        throw new AppError('AUTH_OTP_LOCKED', undefined, { lockedUntil: decision.lockedUntil });
      case 'expired':
        throw new AppError('AUTH_OTP_INVALID');
      case 'invalid':
        await this.prisma.otpAttempt.update({
          where: { id: record.id },
          data: { attempts: decision.attempts, lockedUntil: decision.lockedUntil },
        });
        if (decision.lockedUntil) throw new AppError('AUTH_OTP_LOCKED', undefined, { lockedUntil: decision.lockedUntil });
        throw new AppError('AUTH_OTP_INVALID');
      case 'accepted': {
        // Single-use: only the request that flips consumedAt wins.
        const { count } = await this.prisma.otpAttempt.updateMany({
          where: { id: record.id, consumedAt: null },
          data: { consumedAt: now },
        });
        if (count !== 1) throw new AppError('AUTH_OTP_INVALID');
        return phone;
      }
    }
  }
}
