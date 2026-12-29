import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { CurrentUser, Roles } from '../../common/auth/auth.decorators';
import { AuthUser, isStaff } from '../../common/auth/auth.types';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard';
import { BookingModule } from '../booking';
import { IdentityModule } from '../identity';
import { SupportService } from './application/support.service';
import { TicketPriority } from './domain/sla';

class OpenTicketDto {
  @IsString() @MaxLength(200) subject!: string;
  @IsString() @MaxLength(5000) message!: string;
  @IsOptional() @IsString() @MaxLength(20) bookingRef?: string;
}

class ReplyDto {
  @IsString() @MaxLength(5000) body!: string;
  @IsOptional() @IsIn([true, false]) internal?: boolean;
}

class AssignDto {
  @IsOptional() @IsUUID() assigneeId?: string;
}

class StatusDto {
  @IsIn(['OPEN', 'PENDING', 'RESOLVED', 'CLOSED']) status!: 'OPEN' | 'PENDING' | 'RESOLVED' | 'CLOSED';
  @IsOptional() @IsIn(['LOW', 'NORMAL', 'HIGH', 'URGENT']) priority?: TicketPriority;
}

class QueueDto {
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsUUID() assigneeId?: string;
  @IsOptional() @Type(() => Boolean) mine?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}

class CannedDto {
  @IsString() @MaxLength(100) title!: string;
  @IsString() @MaxLength(3000) body!: string;
  @IsOptional() @IsString() @MaxLength(30) shortcut?: string;
}

const SUPPORT_STAFF = ['ADMIN', 'OPS_MANAGER', 'SUPPORT_AGENT'] as const;

@ApiTags('support')
@ApiBearerAuth()
@Controller()
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Post('support/tickets')
  @RateLimit({ name: 'ticket-open', limit: 10, windowSeconds: 3600, by: ['user'] })
  open(@CurrentUser() user: AuthUser, @Body() dto: OpenTicketDto) {
    return this.support.open(user.sub, dto);
  }

  @Get('me/tickets')
  mine(@CurrentUser() user: AuthUser) {
    return this.support.mine(user.sub);
  }

  @Get('support/tickets/:number')
  view(@CurrentUser() user: AuthUser, @Param('number') number: string) {
    return this.support.view(number, { userId: user.sub, staff: isStaff(user) });
  }

  @Post('support/tickets/:number/messages')
  @RateLimit({ name: 'ticket-reply', limit: 30, windowSeconds: 3600, by: ['user'] })
  reply(@CurrentUser() user: AuthUser, @Param('number') number: string, @Body() dto: ReplyDto) {
    return this.support.reply(user, number, dto);
  }

  // -- staff ---------------------------------------------------------------------

  @Roles(...SUPPORT_STAFF)
  @Get('ops/support/queue')
  queue(@CurrentUser() user: AuthUser, @Query() q: QueueDto) {
    return this.support.queue(q, user);
  }

  @Roles(...SUPPORT_STAFF)
  @Put('ops/support/tickets/:number/assignee')
  @HttpCode(204)
  async assign(@CurrentUser() user: AuthUser, @Param('number') number: string, @Body() dto: AssignDto): Promise<void> {
    await this.support.assign(user, number, dto.assigneeId ?? null);
  }

  @Roles(...SUPPORT_STAFF)
  @Put('ops/support/tickets/:number/status')
  @HttpCode(204)
  async status(@CurrentUser() user: AuthUser, @Param('number') number: string, @Body() dto: StatusDto): Promise<void> {
    await this.support.setStatus(user, number, dto.status, dto.priority);
  }

  @Roles(...SUPPORT_STAFF)
  @Get('ops/support/canned-replies')
  canned() {
    return this.support.cannedReplies();
  }

  @Roles('ADMIN', 'OPS_MANAGER')
  @Post('ops/support/canned-replies')
  saveCanned(@Body() dto: CannedDto) {
    return this.support.saveCanned(undefined, dto);
  }

  @Roles('ADMIN', 'OPS_MANAGER')
  @Put('ops/support/canned-replies/:id')
  updateCanned(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CannedDto) {
    return this.support.saveCanned(id, dto);
  }
}

@Module({
  imports: [BookingModule, IdentityModule],
  controllers: [SupportController],
  providers: [SupportService],
  exports: [SupportService],
})
export class SupportModule {}
