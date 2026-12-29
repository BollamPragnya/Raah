/** Roles inside one partner account (K23). STAFF is the pre-team role and behaves as MANAGER. */
export const TEAM_ROLES = ['OWNER', 'MANAGER', 'VIEWER'] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];
export const INVITABLE_ROLES = ['MANAGER', 'VIEWER'] as const;

export const normaliseRole = (role: string): TeamRole => (role === 'OWNER' ? 'OWNER' : role === 'VIEWER' ? 'VIEWER' : 'MANAGER');

/** Viewers read; owners and managers also edit what the partner sells and answers. */
export const canWrite = (role: string): boolean => normaliseRole(role) !== 'VIEWER';

/** Bank details, the agreement and the team itself are the owner's alone. */
export const canAdminister = (role: string): boolean => normaliseRole(role) === 'OWNER';

export const INVITE_TTL_MS = 7 * 86_400_000;
