import { Injectable } from '@nestjs/common';
import { AppError } from '../errors/app-error';
import { AuthUser, hasAnyRole, isStaff } from './auth.types';

/** Shape of the thing being acted on; only the fields policies care about. */
export interface PolicyResource {
  ownerId?: string;
  assigneeId?: string | null;
  /** Staff member who booked it for the customer (consultant bookings). */
  staffOwnerId?: string | null;
  [key: string]: unknown;
}

export type PolicyAction =
  | 'booking:read'
  | 'booking:cancel'
  | 'booking:modify'
  | 'refund'
  | 'lead:read'
  | 'lead:update'
  | 'quote:write'
  | 'ticket:read'
  | 'catalogue:publish'
  | 'pricing:write'
  | 'report:read'
  | 'fraud:review';

type Rule = (user: AuthUser, resource: PolicyResource) => boolean;

const owner: Rule = (u, r) => r.ownerId !== undefined && r.ownerId === u.sub;

const RULES: Record<PolicyAction, Rule> = {
  // Consultants see only the bookings they made; managers, finance and support see all.
  'booking:read': (u, r) => owner(u, r) || (isStaff(u) && (hasAnyRole(u, ['ADMIN', 'OPS_MANAGER', 'SUPPORT_AGENT', 'FINANCE']) || (hasAnyRole(u, ['CONSULTANT']) && !!r.staffOwnerId && r.staffOwnerId === u.sub))),
  'booking:cancel': (u, r) => owner(u, r) || hasAnyRole(u, ['ADMIN', 'OPS_MANAGER']),
  'booking:modify': (u, r) => owner(u, r) || hasAnyRole(u, ['ADMIN', 'OPS_MANAGER', 'CONSULTANT']),
  refund: (u) => isStaff(u) && hasAnyRole(u, ['ADMIN', 'FINANCE', 'OPS_MANAGER']),
  // Consultants see only the leads assigned to them; managers see everything.
  'lead:read': (u, r) =>
    hasAnyRole(u, ['ADMIN', 'OPS_MANAGER']) || (u.roles.includes('CONSULTANT') && r.assigneeId === u.sub),
  'lead:update': (u, r) =>
    hasAnyRole(u, ['ADMIN', 'OPS_MANAGER']) || (u.roles.includes('CONSULTANT') && r.assigneeId === u.sub),
  'quote:write': (u, r) =>
    hasAnyRole(u, ['ADMIN', 'OPS_MANAGER']) || (u.roles.includes('CONSULTANT') && r.assigneeId === u.sub),
  'ticket:read': (u, r) => owner(u, r) || hasAnyRole(u, ['ADMIN', 'OPS_MANAGER', 'SUPPORT_AGENT']),
  'catalogue:publish': (u) => hasAnyRole(u, ['ADMIN', 'CONTENT_EDITOR']),
  'pricing:write': (u) => hasAnyRole(u, ['ADMIN', 'FINANCE']),
  'report:read': (u) => hasAnyRole(u, ['ADMIN', 'OPS_MANAGER', 'FINANCE']),
  'fraud:review': (u) => hasAnyRole(u, ['ADMIN', 'OPS_MANAGER', 'FINANCE']),
};

/**
 * Row-level authorisation: `can(user, 'refund', booking)`. RBAC (@Roles) gates
 * the route; policies decide whether *this* user may act on *this* record.
 */
@Injectable()
export class PolicyService {
  can(user: AuthUser, action: PolicyAction, resource: PolicyResource = {}): boolean {
    return RULES[action](user, resource);
  }

  assert(user: AuthUser, action: PolicyAction, resource: PolicyResource = {}): void {
    if (!this.can(user, action, resource)) throw new AppError('FORBIDDEN', `Not allowed to ${action}`);
  }
}
