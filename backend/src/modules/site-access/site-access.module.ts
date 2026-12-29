import { Module } from '@nestjs/common';
import { SiteAccessService } from './application/site-access.service';
import { SiteAccessController } from './presentation/site-access.controller';

@Module({
  controllers: [SiteAccessController],
  providers: [SiteAccessService],
  exports: [SiteAccessService],
})
export class SiteAccessModule {}
