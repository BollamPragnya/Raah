export interface OtpRecordState {
  codeMatches: boolean;
  attempts: number;
  maxAttempts: number;
  expiresAt: Date;
  consumedAt: Date | null;
  lockedUntil: Date | null;
}

export type OtpDecision =
  | { outcome: 'accepted' }
  | { outcome: 'invalid'; attempts: number; lockedUntil?: Date }
  | { outcome: 'expired' }
  | { outcome: 'locked'; lockedUntil: Date };

/**
 * Pure decision logic for an OTP verification attempt: 3 wrong tries then a
 * lockout. The caller persists the returned counters.
 */
export function decideOtp(state: OtpRecordState, now: Date, lockoutMinutes: number): OtpDecision {
  if (state.lockedUntil && state.lockedUntil > now) return { outcome: 'locked', lockedUntil: state.lockedUntil };
  if (state.consumedAt || state.expiresAt <= now) return { outcome: 'expired' };
  if (state.codeMatches) return { outcome: 'accepted' };

  const attempts = state.attempts + 1;
  if (attempts >= state.maxAttempts) {
    return { outcome: 'invalid', attempts, lockedUntil: new Date(now.getTime() + lockoutMinutes * 60_000) };
  }
  return { outcome: 'invalid', attempts };
}
