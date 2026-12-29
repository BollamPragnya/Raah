/** Every BullMQ queue in the system, in one place so producers/workers can't drift. */
export const QUEUES = {
  DOMAIN_EVENTS: 'domain-events',
  NOTIFICATIONS: 'notifications',
  NOTIFICATIONS_DLQ: 'notifications-dlq',
  PDF: 'pdf-render',
  BOOKING_FULFILMENT: 'booking-fulfilment',
  OPS_FALLBACK: 'ops-fallback',
  SUPPLIER_TICKETING: 'supplier-ticketing',
  SEARCH_INDEX: 'search-index',
  MEDIA: 'media-resize',
  SCHEDULED: 'scheduled-jobs',
  REPORTS: 'reports',
  PARTNER_ESCALATION: 'partner-escalation',
  CRM_SLA: 'crm-sla',
  ANALYTICS: 'analytics-conversions',
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];
