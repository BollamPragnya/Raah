/** Permission codes a tenant user can hold. Platform staff use RoleName/PolicyService instead; the two never mix. */
export const TENANT_PERMISSIONS = [
  'dashboard:read',
  'branch:manage',
  'employee:manage',
  'customer:read',
  'customer:write',
  'lead:read',
  'lead:write',
  'lead:assign',
  'booking:read',
  'booking:create',
  'booking:cancel',
  'quotation:read',
  'quotation:write',
  'finance:read',
  'finance:write',
  'report:read',
  'branding:write',
  'domain:manage',
  'settings:write',
] as const;

export type TenantPermission = (typeof TENANT_PERMISSIONS)[number];

export const TENANT_ROLES = ['OWNER', 'ADMIN', 'BRANCH_MANAGER', 'AGENT', 'FINANCE_MANAGER', 'CRM_MANAGER'] as const;
export type TenantRole = (typeof TENANT_ROLES)[number];

const ALL: readonly TenantPermission[] = TENANT_PERMISSIONS;

const ROLE_PERMISSIONS: Record<TenantRole, readonly TenantPermission[]> = {
  OWNER: ALL,
  ADMIN: ALL.filter((p) => p !== 'domain:manage'),
  BRANCH_MANAGER: ['dashboard:read', 'employee:manage', 'customer:read', 'customer:write', 'lead:read', 'lead:write', 'lead:assign', 'booking:read', 'booking:create', 'booking:cancel', 'quotation:read', 'quotation:write', 'report:read'],
  AGENT: ['dashboard:read', 'customer:read', 'customer:write', 'lead:read', 'lead:write', 'booking:read', 'booking:create', 'quotation:read', 'quotation:write'],
  FINANCE_MANAGER: ['dashboard:read', 'booking:read', 'finance:read', 'finance:write', 'report:read'],
  CRM_MANAGER: ['dashboard:read', 'customer:read', 'customer:write', 'lead:read', 'lead:write', 'lead:assign', 'quotation:read', 'quotation:write', 'report:read'],
};

export const isTenantRole = (r: string): r is TenantRole => (TENANT_ROLES as readonly string[]).includes(r);

/** Unknown roles get nothing: a typo in the database must never widen access. */
export function permissionsFor(role: string): readonly TenantPermission[] {
  return isTenantRole(role) ? ROLE_PERMISSIONS[role] : [];
}

export const hasTenantPermission = (granted: readonly string[], needed: TenantPermission): boolean => granted.includes(needed);
