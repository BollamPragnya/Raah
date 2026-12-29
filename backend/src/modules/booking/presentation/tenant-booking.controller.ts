import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { BookingStatus } from '@prisma/client';
import { TenantContext } from '../../../common/tenant/tenant-context';
import { CurrentTenant, TenantScoped } from '../../../common/tenant/tenant.decorators';
import { TenantBookingQueryService } from '../application/tenant-booking-query.service';

const STATUSES = Object.values(BookingStatus) as string[];

@ApiTags('tenant-bookings')
@ApiBearerAuth()
@Controller('tenant/bookings')
export class TenantBookingController {
  constructor(private readonly bookings: TenantBookingQueryService) {}

  @TenantScoped('booking:read')
  @Get()
  list(@CurrentTenant() t: TenantContext, @Query('status') status?: string, @Query('search') search?: string, @Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    return this.bookings.list(t, { status: status?.split(',').filter((s) => STATUSES.includes(s)), search, page: page ? Number(page) : undefined, pageSize: pageSize ? Number(pageSize) : undefined });
  }

  // Declared before ':ref' so "summary" is not read as a booking reference.
  @TenantScoped('dashboard:read')
  @Get('summary')
  summary(@CurrentTenant() t: TenantContext) {
    return this.bookings.summary(t);
  }

  @TenantScoped('booking:read')
  @Get(':ref')
  get(@CurrentTenant() t: TenantContext, @Param('ref') ref: string) {
    return this.bookings.get(t, ref);
  }
}
