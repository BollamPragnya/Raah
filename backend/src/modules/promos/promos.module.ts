import { Module } from '@nestjs/common';
import { CatalogueModule } from '../catalogue';
import { PromosService } from './application/promos.service';
import { PromosController } from './presentation/promos.controller';

@Module({
  imports: [CatalogueModule],
  controllers: [PromosController],
  providers: [PromosService],
})
export class PromosModule {}
