/**
 * Enterprise Audit Log Translation Dictionary & Narrative Engine
 * Converts technical dot-notation actions and database diffs into clear, human-understandable narratives.
 */

export type AuditCategory =
  | 'SECURITY'
  | 'BOOKINGS'
  | 'PAYMENTS'
  | 'CATALOGUE'
  | 'OFFERS'
  | 'PRICING'
  | 'CRM'
  | 'PARTNERS'
  | 'TENANTS'
  | 'SYSTEM';

export type AuditSeverity = 'INFO' | 'WARNING' | 'CRITICAL';

export interface AuditActionMeta {
  title: string;
  category: AuditCategory;
  severity: AuditSeverity;
  description?: string;
}

export const CATEGORY_LABELS: Record<AuditCategory, { label: string; color: string; bg: string }> = {
  SECURITY: { label: 'Security & Access', color: 'text-rose-700', bg: 'bg-rose-50 border-rose-200' },
  BOOKINGS: { label: 'Bookings & Travellers', color: 'text-indigo-700', bg: 'bg-indigo-50 border-indigo-200' },
  PAYMENTS: { label: 'Payments & Payouts', color: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-200' },
  CATALOGUE: { label: 'Catalogue & Products', color: 'text-sky-700', bg: 'bg-sky-50 border-sky-200' },
  OFFERS: { label: 'Offers & Promos', color: 'text-amber-700', bg: 'bg-amber-50 border-amber-200' },
  PRICING: { label: 'Pricing & Taxes', color: 'text-purple-700', bg: 'bg-purple-50 border-purple-200' },
  CRM: { label: 'CRM & Staff Shifts', color: 'text-blue-700', bg: 'bg-blue-50 border-blue-200' },
  PARTNERS: { label: 'B2B & Partners', color: 'text-teal-700', bg: 'bg-teal-50 border-teal-200' },
  TENANTS: { label: 'Franchise & Tenants', color: 'text-cyan-700', bg: 'bg-cyan-50 border-cyan-200' },
  SYSTEM: { label: 'System & Data Exports', color: 'text-slate-700', bg: 'bg-slate-50 border-slate-200' },
};

export const SEVERITY_CONFIG: Record<AuditSeverity, { label: string; badge: string; dot: string }> = {
  CRITICAL: { label: 'Critical', badge: 'bg-red-100 text-red-800 border-red-300', dot: 'bg-red-500' },
  WARNING: { label: 'Warning', badge: 'bg-amber-100 text-amber-800 border-amber-300', dot: 'bg-amber-500' },
  INFO: { label: 'Info', badge: 'bg-blue-100 text-blue-800 border-blue-300', dot: 'bg-blue-500' },
};

export const ACTION_DEFINITIONS: Record<string, AuditActionMeta> = {
  // Identity & Staff Security
  'identity.staff.create': { title: 'Staff Member Created', category: 'SECURITY', severity: 'INFO' },
  'identity.staff.update': { title: 'Staff Profile & Roles Updated', category: 'SECURITY', severity: 'WARNING' },
  'identity.staff.status': { title: 'Account Status Changed', category: 'SECURITY', severity: 'CRITICAL' },
  'identity.staff.reset_password': { title: 'Password Reset & Account Unlocked', category: 'SECURITY', severity: 'WARNING' },
  'identity.staff.revoke_sessions': { title: 'Active Sessions Revoked', category: 'SECURITY', severity: 'WARNING' },
  'identity.staff.delete': { title: 'Staff Account Offboarded / Deleted', category: 'SECURITY', severity: 'CRITICAL' },
  'identity.staff.2fa_disable': { title: 'Two-Factor Authentication Disabled', category: 'SECURITY', severity: 'CRITICAL' },
  'identity.staff.password_change': { title: 'Password Changed by Staff', category: 'SECURITY', severity: 'INFO' },
  'identity.staff.profile_update': { title: 'Profile Updated', category: 'SECURITY', severity: 'INFO' },

  // Bookings
  'booking.cancel': { title: 'Booking Cancelled', category: 'BOOKINGS', severity: 'CRITICAL' },
  'booking.abandon': { title: 'Unpaid Booking Abandoned', category: 'BOOKINGS', severity: 'INFO' },
  'booking.modify': { title: 'Booking Itinerary Modified', category: 'BOOKINGS', severity: 'WARNING' },
  'booking.document.attach': { title: 'Travel Document Attached', category: 'BOOKINGS', severity: 'INFO' },
  'booking.document.remove': { title: 'Travel Document Removed', category: 'BOOKINGS', severity: 'INFO' },
  'booking.documents.send': { title: 'Travel Documents Dispatched', category: 'BOOKINGS', severity: 'INFO' },

  // Payments & Payouts
  'payments.refund.approve': { title: 'Customer Refund Approved', category: 'PAYMENTS', severity: 'CRITICAL' },
  'payments.refund.reject': { title: 'Customer Refund Rejected', category: 'PAYMENTS', severity: 'WARNING' },
  'payments.reconcile': { title: 'Payment Gateways Reconciled', category: 'PAYMENTS', severity: 'INFO' },
  'payouts.batch.create': { title: 'Payout Batch Created', category: 'PAYMENTS', severity: 'INFO' },
  'payouts.batch.approve': { title: 'Payout Batch Approved', category: 'PAYMENTS', severity: 'CRITICAL' },
  'payouts.batch.paid': { title: 'Payout Batch Marked as Paid', category: 'PAYMENTS', severity: 'INFO' },
  'payouts.batch.discard': { title: 'Payout Batch Discarded', category: 'PAYMENTS', severity: 'WARNING' },
  'commercial.payment.refund': { title: 'Commercial Payment Refunded', category: 'PAYMENTS', severity: 'CRITICAL' },
  'commercial.payment.captured': { title: 'Commercial Payment Captured', category: 'PAYMENTS', severity: 'INFO' },

  // Pricing & Finance
  'pricing.markup.create': { title: 'Markup Rule Established', category: 'PRICING', severity: 'WARNING' },
  'pricing.markup.delete': { title: 'Markup Rule Deleted', category: 'PRICING', severity: 'WARNING' },
  'pricing.markup.restore': { title: 'Markup Rule Restored', category: 'PRICING', severity: 'INFO' },
  'pricing.tax.create': { title: 'Tax / GST Rule Created', category: 'PRICING', severity: 'WARNING' },
  'pricing.tax.delete': { title: 'Tax / GST Rule Removed', category: 'PRICING', severity: 'WARNING' },
  'commission.rule.create': { title: 'Commission Rule Created', category: 'PRICING', severity: 'WARNING' },
  'commission.rule.deactivate': { title: 'Commission Rule Deactivated', category: 'PRICING', severity: 'WARNING' },

  // CRM & Consultant Shifts
  'crm.consultant.profile': { title: 'Consultant Shift & Capacity Updated', category: 'CRM', severity: 'INFO' },
  'crm.lead.reassign': { title: 'Lead Reassigned to Consultant', category: 'CRM', severity: 'INFO' },
  'crm.lead.merge': { title: 'Duplicate Leads Merged', category: 'CRM', severity: 'INFO' },
  'crm.team.update': { title: 'CRM Team Structure Updated', category: 'CRM', severity: 'INFO' },
  'crm.booking.confirm': { title: 'Booking Confirmed via CRM Desk', category: 'CRM', severity: 'INFO' },

  // Fraud Review
  'fraud.review.approve': { title: 'Flagged Transaction Cleared / Approved', category: 'SECURITY', severity: 'WARNING' },
  'fraud.review.reject': { title: 'Fraudulent Order Blocked', category: 'SECURITY', severity: 'CRITICAL' },
  'fraud.review.escalate': { title: 'Order Escalated for Senior Fraud Review', category: 'SECURITY', severity: 'WARNING' },

  // Catalogue & Publishing
  'catalogue.package.publish': { title: 'Holiday Package Published', category: 'CATALOGUE', severity: 'INFO' },
  'catalogue.package.unpublish': { title: 'Holiday Package Unpublished', category: 'CATALOGUE', severity: 'WARNING' },
  'catalogue.package.archive': { title: 'Holiday Package Archived', category: 'CATALOGUE', severity: 'WARNING' },
  'catalogue.package.days': { title: 'Package Itinerary Days Updated', category: 'CATALOGUE', severity: 'INFO' },
  'catalogue.cruise.stops': { title: 'Cruise Itinerary Ports Updated', category: 'CATALOGUE', severity: 'INFO' },
  'catalogue.cruise.cabins': { title: 'Cruise Cabin Rates Updated', category: 'CATALOGUE', severity: 'INFO' },
  'catalogue.event.seats': { title: 'Event Seat Capacity Updated', category: 'CATALOGUE', severity: 'INFO' },

  // Offers & Promos
  'offers.coupon.create': { title: 'Discount Coupon Created', category: 'OFFERS', severity: 'INFO' },
  'offers.coupon.toggle': { title: 'Coupon Status Toggled', category: 'OFFERS', severity: 'WARNING' },
  'offers.flash.create': { title: 'Flash Sale Configured', category: 'OFFERS', severity: 'INFO' },
  'offers.service.create': { title: 'Targeted Service Offer Created', category: 'OFFERS', severity: 'INFO' },
  'offers.service.publish': { title: 'Targeted Offer Published Live', category: 'OFFERS', severity: 'INFO' },
  'offers.service.unpublish': { title: 'Targeted Offer Taken Offline', category: 'OFFERS', severity: 'WARNING' },
  'promos.create': { title: 'Promotional Banner Created', category: 'OFFERS', severity: 'INFO' },
  'promos.active': { title: 'Promotional Banner Toggled', category: 'OFFERS', severity: 'INFO' },

  // Wallet & Loyalty
  'wallet.adjust': { title: 'Manual Wallet Balance Adjustment', category: 'PAYMENTS', severity: 'CRITICAL' },
  'wallet.giftcard.issue': { title: 'Gift Card Batch Issued', category: 'PAYMENTS', severity: 'WARNING' },
  'loyalty.adjust': { title: 'Loyalty Points Manual Adjustment', category: 'PAYMENTS', severity: 'WARNING' },

  // Data Exports & System
  'audit.export': { title: 'Audit Trail Exported to CSV', category: 'SYSTEM', severity: 'WARNING' },
  'tenant.lead.export': { title: 'Leads Data Exported', category: 'SYSTEM', severity: 'WARNING' },
  'tenant.commission.export': { title: 'Commission Statements Exported', category: 'SYSTEM', severity: 'WARNING' },
};

/**
 * Returns human-readable metadata for any dot-notation action.
 * If not explicitly registered, extracts smart domain heuristics so no event is left unformatted.
 */
export function getAuditActionMeta(rawAction: string): AuditActionMeta {
  if (ACTION_DEFINITIONS[rawAction]) {
    return ACTION_DEFINITIONS[rawAction];
  }

  // Handle template actions like 'catalogue.package.publish', 'fraud.review.DECLINED', etc.
  const parts = rawAction.split('.');
  const domain = parts[0]?.toLowerCase() || '';

  let category: AuditCategory = 'SYSTEM';
  let severity: AuditSeverity = 'INFO';

  if (['identity', 'auth', 'security', 'flags'].includes(domain)) {
    category = 'SECURITY';
    if (rawAction.includes('delete') || rawAction.includes('suspend') || rawAction.includes('disable')) severity = 'CRITICAL';
    else if (rawAction.includes('reset') || rawAction.includes('revoke') || rawAction.includes('update')) severity = 'WARNING';
  } else if (['booking', 'group'].includes(domain)) {
    category = 'BOOKINGS';
    if (rawAction.includes('cancel')) severity = 'CRITICAL';
    else if (rawAction.includes('modify') || rawAction.includes('price')) severity = 'WARNING';
  } else if (['payments', 'payouts', 'commercial', 'wallet'].includes(domain)) {
    category = 'PAYMENTS';
    if (rawAction.includes('refund') || rawAction.includes('adjust') || rawAction.includes('waive')) severity = 'CRITICAL';
    else if (rawAction.includes('approve') || rawAction.includes('discard')) severity = 'WARNING';
  } else if (['pricing', 'tax', 'commission'].includes(domain)) {
    category = 'PRICING';
    severity = 'WARNING';
  } else if (['catalogue', 'inventory', 'media'].includes(domain)) {
    category = 'CATALOGUE';
    if (rawAction.includes('delete') || rawAction.includes('unpublish') || rawAction.includes('archive')) severity = 'WARNING';
  } else if (['offers', 'promos'].includes(domain)) {
    category = 'OFFERS';
  } else if (['crm'].includes(domain)) {
    category = 'CRM';
  } else if (['partner', 'agent'].includes(domain)) {
    category = 'PARTNERS';
    if (rawAction.includes('reject') || rawAction.includes('terminate')) severity = 'CRITICAL';
    else if (rawAction.includes('approve') || rawAction.includes('wallet')) severity = 'WARNING';
  } else if (['tenant', 'franchise', 'territory', 'agreement'].includes(domain)) {
    category = 'TENANTS';
    if (rawAction.includes('terminate') || rawAction.includes('suspend') || rawAction.includes('delete')) severity = 'CRITICAL';
    else if (rawAction.includes('approve') || rawAction.includes('waive')) severity = 'WARNING';
  }

  // Generate readable title from words: e.g. "tenant.branch.create" -> "Tenant Branch Create"
  const title = parts
    .map((p) => p.replace(/[_$-]/g, ' '))
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' · ');

  return { title, category, severity };
}

/**
 * Builds a natural English narrative sentence explaining the change.
 */
export function formatAuditNarrative(
  action: string,
  actorName: string,
  entityType: string,
  entityId: string,
  before: unknown,
  after: unknown,
): string {
  const meta = getAuditActionMeta(action);
  const beforeObj = (before && typeof before === 'object' ? before : {}) as Record<string, unknown>;
  const afterObj = (after && typeof after === 'object' ? after : {}) as Record<string, unknown>;

  switch (action) {
    case 'identity.staff.status':
      return `${actorName} changed staff account status to "${afterObj.status || 'UPDATED'}". Active sessions were automatically terminated.`;
    case 'identity.staff.revoke_sessions':
      return `${actorName} forcefully terminated all active web and mobile login sessions for this employee.`;
    case 'identity.staff.reset_password':
      return `${actorName} generated a temporary password reset and unlocked the staff member's security rate-limit counters.`;
    case 'identity.staff.delete':
      return `${actorName} soft-deleted the staff record, archived access history, and permanently revoked credentials.`;
    case 'identity.staff.update': {
      const roles = Array.isArray(afterObj.roles) ? afterObj.roles.join(', ') : '';
      return `${actorName} updated profile details (Name: "${afterObj.name || '-'}", Roles: [${roles}]).`;
    }
    case 'identity.staff.create':
      return `${actorName} created a new staff account (${afterObj.email || entityId}).`;
    case 'identity.staff.2fa_disable':
      return `${actorName} removed two-factor authentication requirements for this staff account.`;

    case 'booking.cancel': {
      const refund = afterObj.refundPaise ? `₹${((Number(afterObj.refundPaise) || 0) / 100).toLocaleString('en-IN')}` : '₹0';
      const reason = afterObj.reason ? ` Reason: "${afterObj.reason}".` : '';
      return `${actorName} cancelled booking #${afterObj.ref || entityId.slice(0, 8)} (${afterObj.scope || 'whole'} scope). Calculated refund: ${refund}.${reason}`;
    }
    case 'booking.abandon':
      return `${actorName} marked unpaid booking #${afterObj.ref || entityId.slice(0, 8)} as abandoned and released held inventory.`;

    case 'pricing.markup.create': {
      const bps = Number(afterObj.valueBps) || 0;
      return `${actorName} added a new markup rule "${afterObj.name || 'Rule'}" with a ${bps / 100}% service charge margin.`;
    }
    case 'pricing.markup.delete':
      return `${actorName} deleted markup rule #${entityId.slice(0, 8)}.`;

    case 'crm.consultant.profile': {
      const teams = Array.isArray(afterObj.teams) ? afterObj.teams.join(', ') : 'All teams';
      const max = afterObj.maxOpen ? ` (Max concurrent: ${afterObj.maxOpen})` : '';
      return `${actorName} updated consultant shift schedule and team assignment: [${teams}]${max}.`;
    }
    case 'crm.lead.reassign':
      return `${actorName} reassigned lead to consultant #${String(afterObj.assigneeId || '').slice(0, 8)}.`;
    case 'crm.lead.merge':
      return `${actorName} merged duplicate lead #${entityId.slice(0, 8)} into primary lead.`;

    case 'payments.refund.approve': {
      const amount = afterObj.amountPaise ? `₹${((Number(afterObj.amountPaise) || 0) / 100).toLocaleString('en-IN')}` : '';
      return `${actorName} approved customer refund of ${amount} for booking #${String(afterObj.bookingId || entityId).slice(0, 8)}.`;
    }

    case 'audit.export':
      return `${actorName} downloaded a CSV export of security audit logs.`;

    default:
      if (before && !after) {
        return `${actorName} deleted ${entityType} record #${entityId.slice(0, 8)}.`;
      }
      if (!before && after) {
        return `${actorName} created a new ${entityType} record (#${entityId.slice(0, 8)}).`;
      }
      return `${actorName} performed ${meta.title} on ${entityType} #${entityId.slice(0, 8)}.`;
  }
}

export interface FieldDiff {
  field: string;
  label: string;
  oldValue: string;
  newValue: string;
  type: 'added' | 'removed' | 'modified';
}

/**
 * Compares before and after states and returns formatted, human-friendly field diffs.
 */
export function computeFieldDiffs(before: unknown, after: unknown): FieldDiff[] {
  const b = (before && typeof before === 'object' ? before : {}) as Record<string, unknown>;
  const a = (after && typeof after === 'object' ? after : {}) as Record<string, unknown>;

  const allKeys = Array.from(new Set([...Object.keys(b), ...Object.keys(a)]));
  const diffs: FieldDiff[] = [];

  for (const key of allKeys) {
    if (['id', 'updatedAt', 'createdAt', 'correlationId'].includes(key)) continue;

    const valOld = b[key];
    const valNew = a[key];

    if (JSON.stringify(valOld) === JSON.stringify(valNew)) continue;

    let type: 'added' | 'removed' | 'modified' = 'modified';
    if (valOld === undefined || valOld === null) type = 'added';
    else if (valNew === undefined || valNew === null) type = 'removed';

    diffs.push({
      field: key,
      label: formatFieldLabel(key),
      oldValue: formatValue(key, valOld),
      newValue: formatValue(key, valNew),
      type,
    });
  }

  return diffs;
}

function formatFieldLabel(key: string): string {
  // Convert camelCase or snake_case to Title Case
  return key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatValue(key: string, val: unknown): string {
  if (val === undefined || val === null) return '—';

  // Currency / Paise detection
  if (key.toLowerCase().endsWith('paise') && typeof val === 'number') {
    return `₹${(val / 100).toLocaleString('en-IN')}`;
  }

  // Basis points (Bps) detection
  if (key.toLowerCase().endsWith('bps') && typeof val === 'number') {
    return `${val / 100}%`;
  }

  // Boolean
  if (typeof val === 'boolean') {
    return val ? 'Yes' : 'No';
  }

  // Arrays
  if (Array.isArray(val)) {
    if (val.length === 0) return '(empty list)';
    return val.map((x) => (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(', ');
  }

  // Objects
  if (typeof val === 'object') {
    return JSON.stringify(val);
  }

  return String(val);
}

