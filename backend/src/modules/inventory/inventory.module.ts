import { Module } from '@nestjs/common';
import { InventoryEventsHandler } from './application/inventory-events.handler';
import { InventoryService } from './application/inventory.service';
import { InventoryController } from './presentation/inventory.controller';

@Module({
  controllers: [InventoryController],
  providers: [InventoryService, InventoryEventsHandler],
  exports: [InventoryService],
})
export class InventoryModule {}
