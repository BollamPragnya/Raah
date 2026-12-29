export type NotificationChannel = 'EMAIL' | 'SMS' | 'PUSH' | 'WHATSAPP';

/**
 * Contract between producers (any module) and the notifications worker. A
 * "direct" job addresses a raw phone/email (e.g. OTP before the user exists);
 * an "event" job is resolved to channels by user preference.
 */
export type NotificationJob =
  | {
      kind: 'direct';
      channel: NotificationChannel;
      to: string;
      templateKey: string;
      data: Record<string, unknown>;
      locale?: string;
      userId?: string;
      /** Marks transactional/critical messages that ignore marketing preferences. */
      critical?: boolean;
      /** If this channel fails permanently (e.g. number not on WhatsApp), resend on this one. */
      fallbackChannel?: NotificationChannel;
      /** Files to attach to an email (stored objects), for example an agreement PDF. */
      documents?: Array<{ bucket: string; key: string; filename: string; mime: string }>;
    }
  | {
      kind: 'event';
      event: string;
      userId: string;
      data: Record<string, unknown>;
    }
  /** Internal: deliver one already-rendered notification_log row (retried with backoff). */
  | { kind: 'deliver'; logId: string };
