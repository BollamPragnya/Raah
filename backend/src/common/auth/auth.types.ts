export const STAFF_ROLES = [
  'SUPER_ADMIN',
  'ADMIN',
  'OPS_MANAGER',
  'CONSULTANT',
  'SUPPORT_AGENT',
  'FINANCE',
  'CONTENT_EDITOR',
] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];
export type RoleName = 'CUSTOMER' | 'PARTNER' | StaffRole;

/** Claims carried in the access token (kept small: it is sent on every request). */
export interface AuthUser {
  sub: string;
  roles: RoleName[];
  kind: 'customer' | 'staff' | 'partner' | 'tenant';
  /** Session id, lets us revoke/blacklist a single login. */
  sid: string;
}

export const isStaff = (u: AuthUser): boolean => u.kind === 'staff';
export const hasAnyRole = (u: AuthUser, roles: readonly RoleName[]): boolean =>
  u.roles.includes('SUPER_ADMIN') || roles.some((r) => u.roles.includes(r));

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}
