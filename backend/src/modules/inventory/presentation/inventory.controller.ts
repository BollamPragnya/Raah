import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { AuditService } from '../../../common/audit/audit.service';
import { AppError } from '../../../common/errors/app-error';
import { InventoryService } from '../application/inventory.service';
import {
  AvailabilityQueryDto,
  CreateDepartureDto,
  DepartureStatusDto,
  ResizeDto,
  SetRatesDto,
} from './dto/inventory.dto';

const DISPLAY_CAP = 10;

@ApiTags('inventory')
@Controller()
export class InventoryController {
  constructor(
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
  ) {}

  /** Public: per-date availability. Large counts are capped so stock isn't leaked to competitors. */
  @Public()
  @Get('availability')
  async availability(@Query() q: AvailabilityQueryDto) {
    const from = new Date(q.from);
    const to = new Date(q.to);
    if (to < from || to.getTime() - from.getTime() > 1100 * 86_400_000) throw new AppError('VALIDATION_FAILED', 'Invalid date range');
    const departures = await this.inventory.listDepartures(q.itemType, q.itemId, from, to);
    return departures.map((d) => ({
      departureId: d.id,
      date: d.date.toISOString().slice(0, 10),
      endDate: d.endDate?.toISOString().slice(0, 10) ?? null,
      status: d.status,
      available: Math.min(d.available, DISPLAY_CAP),
      moreThanCap: d.available > DISPLAY_CAP,
      lowStock: d.available > 0 && d.available <= 3,
      soldOut: d.available === 0,
    }));
  }

  // -- admin / ops --------------------------------------------------------------

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Post('admin/inventory/departures')
  async createDeparture(@CurrentUser() user: AuthUser, @Body() dto: CreateDepartureDto) {
    const d = await this.inventory.createDeparture({
      ...dto,
      date: new Date(dto.date),
      endDate: dto.endDate ? new Date(dto.endDate) : undefined,
    });
    await this.audit.record({ actorId: user.sub, action: 'inventory.departure.create', entityType: 'departure', entityId: d.id, after: d });
    return d;
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Put('admin/inventory/departures/:id/capacity')
  async resize(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ResizeDto) {
    const before = await this.inventory.getDeparture(id);
    const after = await this.inventory.resize(id, dto.total);
    await this.audit.record({ actorId: user.sub, action: 'inventory.capacity.resize', entityType: 'departure', entityId: id, before, after });
    return after;
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Put('admin/inventory/departures/:id/status')
  @HttpCode(204)
  async status(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DepartureStatusDto): Promise<void> {
    await this.inventory.setStatus(id, dto.status);
    await this.audit.record({ actorId: user.sub, action: 'inventory.departure.status', entityType: 'departure', entityId: id, after: dto });
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER', 'FINANCE')
  @Put('admin/inventory/rates')
  async rates(@CurrentUser() user: AuthUser, @Body() dto: SetRatesDto) {
    const count = await this.inventory.setRates(dto.rates.map((r) => ({ ...r, date: new Date(r.date) })));
    await this.audit.record({ actorId: user.sub, action: 'inventory.rates.set', entityType: 'rate_calendar', entityId: 'bulk', after: { count } });
    return { updated: count };
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER')
  @Post('admin/inventory/consistency-check')
  @HttpCode(200)
  check() {
    return this.inventory.checkConsistency();
  }
}
