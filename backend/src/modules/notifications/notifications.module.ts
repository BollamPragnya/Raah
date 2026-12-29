import { Module } from '@nestjs/common';
import { BookingModule } from '../booking';
import { IdentityModule } from '../identity';
import { NotificationsEventsHandler } from './application/notifications-events.handler';
import { NotificationsProcessor } from './application/notifications.processor';
import { BookingNotifier } from './application/booking-notifier.service';
import { NotificationsService } from './application/notifications.service';
import { TemplateAdminService } from './application/template-admin.service';
import { channelProviders, ProviderRegistry } from './infrastructure/providers';
import { NotificationsController } from './presentation/notifications.controller';

@Module({
  imports: [IdentityModule, BookingModule],
  controllers: [NotificationsController],
  providers: [channelProviders, ProviderRegistry, NotificationsService, NotificationsProcessor, NotificationsEventsHandler, TemplateAdminService, BookingNotifier],
  exports: [NotificationsService, BookingNotifier],
})
export class NotificationsModule {}
