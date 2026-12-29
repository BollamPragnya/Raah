import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { CurrentUser, Roles } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { FraudService } from '../application/fraud.service';

class QueueQueryDto {
  @IsOptional() @IsIn(['OPEN', 'APPROVED', 'REJECTED']) status?: 'OPEN' | 'APPROVED' | 'REJECTED';
}

class ResolveDto {
  @IsIn(['approve', 'reject']) decision!: 'approve' | 'reject';
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
}

@ApiTags('fraud')
@ApiBearerAuth()
@Roles('ADMIN', 'OPS_MANAGER', 'FINANCE')
@Controller('admin/fraud')
export class FraudController {
  constructor(private readonly fraud: FraudService) {}

  @Get('queue')
  queue(@Query() q: QueueQueryDto) {
    return this.fraud.queue(q.status);
  }

  @Get('stats')
  stats() {
    return this.fraud.stats();
  }

  @Post('queue/:bookingId/resolve')
  @HttpCode(204)
  async resolve(@CurrentUser() user: AuthUser, @Param('bookingId', ParseUUIDPipe) bookingId: string, @Body() dto: ResolveDto): Promise<void> {
    await this.fraud.resolve(user, bookingId, dto.decision, dto.notes);
  }
}
