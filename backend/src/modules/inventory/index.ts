// The only file other modules may import from inventory.
export { InventoryModule } from './inventory.module';
export {
  InventoryService,
  HOLD_TTL_SECONDS,
  type DepartureView,
  type HoldRequest,
  type HoldView,
} from './application/inventory.service';
export { expandDates, planStay, readableDay, stayNights, isoDay as isoCalendarDay } from './domain/rate-calendar';
