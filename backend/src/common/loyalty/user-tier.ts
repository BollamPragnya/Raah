/**
 * A tiny contract so the offers engine can ask "what tier is this customer?" without importing the loyalty module
 * (loyalty already depends on booking, which depends on pricing, which depends on offers).
 */
export const TIERS = ['MEMBER', 'SILVER', 'GOLD', 'PLATINUM'] as const;
export type Tier = (typeof TIERS)[number];

export const tierAtLeast = (tier: string | undefined, min: string): boolean => TIERS.indexOf((tier ?? 'MEMBER') as Tier) >= TIERS.indexOf(min as Tier);

export interface UserTierProvider {
  tierOf(userId: string): Promise<Tier>;
}

export const USER_TIER = Symbol('USER_TIER');
