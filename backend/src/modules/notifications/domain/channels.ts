import { NotificationChannel } from '../../../common/queue/jobs';

export interface EventPolicy {
  channels: readonly NotificationChannel[];
  /** Marketing events respect the user's marketing opt-in; transactional ones do not. */
  category: 'transactional' | 'marketing';
  /** Must reach the user even if they muted the channel (OTP, payment problems, safety). */
  critical?: boolean;
}

/** Which channels each event uses. One place to tune what the product says, and where. */
export const EVENT_POLICY: Record<string, EventPolicy> = {
  'user.registered': { channels: ['EMAIL', 'PUSH'], category: 'transactional' },
  'booking.confirmed': { channels: ['EMAIL', 'SMS', 'WHATSAPP', 'PUSH'], category: 'transactional', critical: true },
  'booking.fulfilled': { channels: ['EMAIL', 'WHATSAPP', 'PUSH'], category: 'transactional' },
  'booking.cancelled': { channels: ['EMAIL', 'SMS', 'WHATSAPP', 'PUSH'], category: 'transactional', critical: true },
  'booking.expired': { channels: ['EMAIL', 'PUSH'], category: 'transactional' },
  'booking.modified': { channels: ['EMAIL', 'PUSH'], category: 'transactional' },
  'refund.processed': { channels: ['EMAIL', 'SMS', 'PUSH'], category: 'transactional', critical: true },
  'payment.balance_due': { channels: ['EMAIL', 'SMS', 'WHATSAPP', 'PUSH'], category: 'transactional', critical: true },
  'flight.status_changed': { channels: ['SMS', 'WHATSAPP', 'PUSH'], category: 'transactional', critical: true },
  'cart.abandoned': { channels: ['EMAIL', 'WHATSAPP', 'PUSH'], category: 'marketing' },
  'quote.published': { channels: ['EMAIL', 'WHATSAPP'], category: 'transactional' },
  'partner.alert': { channels: ['EMAIL', 'PUSH'], category: 'transactional', critical: true },
  'lead.assigned': { channels: ['EMAIL', 'PUSH'], category: 'transactional', critical: true },
  'lead.follow_up_due': { channels: ['EMAIL', 'PUSH'], category: 'transactional', critical: true },
  'lead.sla_breached': { channels: ['EMAIL', 'PUSH'], category: 'transactional', critical: true },
  'ops.task_created': { channels: ['EMAIL', 'PUSH'], category: 'transactional', critical: true },
  'ticket.replied': { channels: ['EMAIL', 'PUSH'], category: 'transactional' },
  'review.invite': { channels: ['EMAIL', 'PUSH'], category: 'transactional' },
  'ticket.opened': { channels: ['EMAIL'], category: 'transactional' },
  'wallet.credited': { channels: ['EMAIL', 'PUSH'], category: 'transactional' },
};

export interface Preferences {
  email: boolean;
  sms: boolean;
  push: boolean;
  whatsapp: boolean;
  marketing: boolean;
}

export const DEFAULT_PREFERENCES: Preferences = { email: true, sms: true, push: true, whatsapp: true, marketing: false };

export interface Reachability {
  email: boolean;
  phone: boolean;
  devices: boolean;
}

const PREF_KEY: Record<NotificationChannel, keyof Preferences> = { EMAIL: 'email', SMS: 'sms', PUSH: 'push', WHATSAPP: 'whatsapp' };

/**
 * Channels to use for an event, honouring opt-outs and what we can actually
 * reach. Critical events override a muted channel but never invent an address.
 */
export function resolveChannels(event: string, prefs: Preferences, reach: Reachability): NotificationChannel[] {
  const policy = EVENT_POLICY[event];
  if (!policy) return [];
  if (policy.category === 'marketing' && !prefs.marketing) return [];

  const canReach = (c: NotificationChannel) =>
    c === 'EMAIL' ? reach.email : c === 'PUSH' ? reach.devices : reach.phone;

  const wanted = policy.channels.filter((c) => canReach(c) && (policy.critical || prefs[PREF_KEY[c]]));
  // WhatsApp and SMS carry the same message: if WhatsApp is going out, skip the SMS unless critical.
  if (wanted.includes('WHATSAPP') && wanted.includes('SMS') && !policy.critical) return wanted.filter((c) => c !== 'SMS');
  return wanted;
}
