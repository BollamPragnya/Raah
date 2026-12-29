import { Module } from '@nestjs/common';
import { CatalogueAdminService } from './application/catalogue-admin.service';
import { CatalogueEventsHandler } from './application/catalogue-events.handler';
import { CatalogueFacade } from './application/catalogue-facade.service';
import { CatalogueReadService } from './application/catalogue-read.service';
import { MediaService } from './application/media.service';
import { InventoryModule } from '../inventory';
import { MediaModule } from '../media';
import { WebRevalidator } from './infrastructure/web-revalidator';
import { CatalogueAdminController } from './presentation/catalogue-admin.controller';
import { CataloguePublicController } from './presentation/catalogue-public.controller';
import { CmsAdminController } from './presentation/cms-admin.controller';

@Module({
  imports: [MediaModule, InventoryModule],
  controllers: [CataloguePublicController, CatalogueAdminController, CmsAdminController],
  providers: [
    CatalogueAdminService,
    CatalogueReadService,
    CatalogueFacade,
    MediaService,
    CatalogueEventsHandler,
    WebRevalidator,
  ],
  exports: [CatalogueFacade, MediaService, CatalogueAdminService],
})
export class CatalogueModule {}
