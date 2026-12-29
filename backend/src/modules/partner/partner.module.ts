import { Module } from '@nestjs/common';
import { CatalogueModule } from '../catalogue';
import { IdentityModule } from '../identity';
import { InventoryModule } from '../inventory';
import { MediaModule } from '../media';
import { PartnerLiteModule } from '../partner-lite';
import { PartnerAccountService } from './application/partner-account.service';
import { PartnerBulkRatesService } from './application/partner-bulk-rates.service';
import { PartnerContentService } from './application/partner-content.service';
import { PartnerDirectory } from './application/partner-directory.service';
import { PartnerDocsService } from './application/partner-docs.service';
import { PartnerEventsHandler } from './application/partner-events.handler';
import { PartnerNotificationsService } from './application/partner-notifications.service';
import { PartnerTeamService } from './application/partner-team.service';
import { PartnerPhotosService } from './application/partner-photos.service';
import { PartnerPortalService } from './application/partner-portal.service';
import { PartnerAdminController } from './presentation/partner-admin.controller';
import { PartnerController } from './presentation/partner.controller';

/** Phase 2 partner portal backend: accounts, KYC, listings, rates and calendars, behind admin approval. */
@Module({
  imports: [IdentityModule, PartnerLiteModule, CatalogueModule, InventoryModule, MediaModule],
  controllers: [PartnerController, PartnerAdminController],
  providers: [PartnerAccountService, PartnerContentService, PartnerDocsService, PartnerPortalService, PartnerDirectory, PartnerPhotosService, PartnerBulkRatesService, PartnerTeamService, PartnerNotificationsService, PartnerEventsHandler],
  exports: [PartnerDirectory],
})
export class PartnerModule {}
