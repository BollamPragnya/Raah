/** Icons staff can pick for a perk. The storefront draws each one, so the popup always looks the same. */
export const PERK_ICONS = ['flight', 'hotel', 'holiday', 'cruise', 'bus', 'cab', 'experience'] as const;
export type PerkIcon = (typeof PERK_ICONS)[number];

export interface Perk {
  icon: PerkIcon;
  title: string;
  value: string;
}

/** The popup is a carousel of at most this many slides, so no more than this many can be switched on at once. */
export const MAX_ON = 4;

export type SlideStatus = 'live' | 'scheduled' | 'expired' | 'off';

interface Window {
  active: boolean;
  startsAt: Date;
  endsAt: Date | null;
}

export function statusOf(s: Window, now = new Date()): SlideStatus {
  if (!s.active) return 'off';
  if (s.endsAt && s.endsAt <= now) return 'expired';
  return s.startsAt > now ? 'scheduled' : 'live';
}

/** Switched on and not yet over: live now or waiting for its start date. These are the ones counted against MAX_ON. */
export const isOn = (s: Window, now = new Date()): boolean => statusOf(s, now) === 'live' || statusOf(s, now) === 'scheduled';
