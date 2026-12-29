import { Module } from '@nestjs/common';
import { CrmModule } from '../crm';
import { IdentityModule } from '../identity';
import { InboxService } from './application/inbox.service';
import { RealtimePublisher } from './infrastructure/realtime';
import { WHATSAPP_SENDER, WhatsAppCloudSender } from './infrastructure/whatsapp-sender';
import { CommsController } from './presentation/comms.controller';
import { RealtimeGateway } from './presentation/realtime.gateway';

/** Everything comms needs except the socket server (that runs in its own process). */
@Module({
  imports: [IdentityModule, CrmModule],
  controllers: [CommsController],
  providers: [InboxService, RealtimePublisher, WhatsAppCloudSender, { provide: WHATSAPP_SENDER, useExisting: WhatsAppCloudSender }],
  exports: [InboxService, RealtimePublisher],
})
export class CommsModule {}

/** Loaded only by the realtime entry point (src/realtime.ts). */
@Module({ imports: [CommsModule], providers: [RealtimeGateway] })
export class RealtimeGatewayModule {}
