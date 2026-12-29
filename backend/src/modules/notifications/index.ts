// The only file other modules may import from notifications.
export { NotificationsModule } from './notifications.module';
export { NotificationsService, type MessageDocument } from './application/notifications.service';
export { BookingNotifier, type BookingMessage, type BookingMessageResult } from './application/booking-notifier.service';
export { DEFAULT_TEMPLATES } from './domain/default-templates';
