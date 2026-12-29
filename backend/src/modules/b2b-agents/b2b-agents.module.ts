import { Body, Controller, Delete, Get, Headers, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { CurrentUser, Roles } from '../../common/auth/auth.decorators';
import { AuthUser } from '../../common/auth/auth.types';
import { DomainEvent } from '../../common/events/event-catalog';
import { Idempotent } from '../../common/idempotency/idempotency.interceptor';
import { OnDomainEvent } from '../../common/outbox/event-handler.decorator';
import { uuid7 } from '../../common/ids/uuid7';
import { BookingModule } from '../booking';
import { IdentityModule } from '../identity';
import { PaymentsModule } from '../payments';
import { CreateQuoteDto, PricingModule } from '../pricing';
import { AgentService } from './application/agent.service';

class AgentDto {
  @IsString() @MinLength(2) @MaxLength(150) name!: string;
  @IsOptional() @IsString() @MaxLength(20) gstin?: string;
  @IsEmail() contactEmail!: string;
  @IsOptional() @IsString() @MaxLength(20) contactPhone?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(2_000_000_000) creditLimitPaise?: number;
}
class AgentPatchDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(150) name?: string;
  @IsOptional() @IsString() @MaxLength(20) gstin?: string;
  @IsOptional() @IsEmail() contactEmail?: string;
  @IsOptional() @IsString() @MaxLength(20) contactPhone?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(2_000_000_000) creditLimitPaise?: number;
  @IsOptional() @IsIn(['ACTIVE', 'SUSPENDED']) status?: 'ACTIVE' | 'SUSPENDED';
}
class MemberDto {
  @IsString() @MaxLength(20) phone!: string;
  @IsIn(['OWNER', 'AGENT']) role!: 'OWNER' | 'AGENT';
}
class TopUpDto {
  @Type(() => Number) @IsInt() amountPaise!: number;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}
class AdjustDto {
  @Type(() => Number) @IsInt() amountPaise!: number;
  @IsString() @MaxLength(300) note!: string;
}
class NetRateDto {
  @IsString() @MaxLength(120) name!: string;
  @IsIn(['GLOBAL', 'PRODUCT_TYPE', 'DESTINATION', 'ITEM']) scope!: 'GLOBAL' | 'PRODUCT_TYPE' | 'DESTINATION' | 'ITEM';
  @IsOptional() @IsString() productType?: string;
  @IsOptional() @IsUUID() destinationId?: string;
  @IsOptional() @IsString() itemId?: string;
  @IsIn(['PERCENT', 'FLAT']) kind!: 'PERCENT' | 'FLAT';
  @IsOptional() @IsInt() @Min(0) @Max(10_000) valueBps?: number;
  @IsOptional() @IsInt() @Min(0) flatPaise?: number;
}

@Injectable()
class AgentEventsHandler {
  constructor(private readonly agents: AgentService) {}

  /** A refund on a wallet-paid booking goes back to the agent's wallet. */
  @OnDomainEvent('refund.processed')
  async onRefund(e: DomainEvent<'refund.processed'>): Promise<void> {
    await this.agents.onRefundProcessed(e.payload.bookingId, e.payload.refundId, e.payload.amountPaise);
  }
}

/** What a travel agent does: see their wallet, get net-rate quotes, pay for a held booking from the wallet. */
@ApiTags('b2b-agents')
@ApiBearerAuth()
@Controller('agent')
class AgentController {
  constructor(private readonly agents: AgentService) {}

  @Get('me')
  me(@CurrentUser() u: AuthUser) {
    return this.agents.me(u.sub);
  }

  @Post('quote')
  @HttpCode(200)
  quote(@CurrentUser() u: AuthUser, @Body() dto: CreateQuoteDto) {
    return this.agents.quote(u.sub, dto);
  }

  @Post('bookings/:ref/charge')
  @HttpCode(200)
  @Idempotent({ required: false })
  charge(@CurrentUser() u: AuthUser, @Param('ref') ref: string) {
    return this.agents.chargeBooking(u.sub, ref);
  }

  @Get('ledger')
  async ledger(@CurrentUser() u: AuthUser) {
    const m = await this.agents.membership(u.sub);
    return this.agents.ledger(m.agentId);
  }

  @Get('members')
  async members(@CurrentUser() u: AuthUser) {
    const m = await this.agents.membership(u.sub, { roles: ['OWNER'] });
    return this.agents.members(m.agentId);
  }

  @Post('members')
  async addMember(@CurrentUser() u: AuthUser, @Body() dto: MemberDto) {
    const m = await this.agents.membership(u.sub, { roles: ['OWNER'] });
    return this.agents.addMember(u.sub, m.agentId, dto.phone, dto.role);
  }

  @Delete('members/:userId')
  @HttpCode(204)
  async removeMember(@CurrentUser() u: AuthUser, @Param('userId', ParseUUIDPipe) userId: string): Promise<void> {
    const m = await this.agents.membership(u.sub, { roles: ['OWNER'] });
    await this.agents.removeMember(u.sub, m.agentId, userId);
  }
}

/** Ops side: onboard agents, set their credit and net rates, top up wallets. */
@ApiTags('b2b-agents-admin')
@ApiBearerAuth()
@Roles('ADMIN', 'FINANCE')
@Controller('admin/agents')
class AgentAdminController {
  constructor(private readonly agents: AgentService) {}

  @Get()
  list() {
    return this.agents.listAgents();
  }

  @Post()
  create(@CurrentUser() a: AuthUser, @Body() dto: AgentDto) {
    return this.agents.createAgent(a, dto);
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.agents.agentDetail(id);
  }

  @Put(':id')
  update(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AgentPatchDto) {
    return this.agents.updateAgent(a, id, dto);
  }

  @Post(':id/members')
  addMember(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MemberDto) {
    return this.agents.addMember(a.sub, id, dto.phone, dto.role);
  }

  @Delete(':id/members/:userId')
  @HttpCode(204)
  async removeMember(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('userId', ParseUUIDPipe) userId: string): Promise<void> {
    await this.agents.removeMember(a.sub, id, userId);
  }

  @Post(':id/rates')
  setRate(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NetRateDto) {
    return this.agents.setNetRate(a, id, dto);
  }

  @Delete(':id/rates/:ruleId')
  @HttpCode(204)
  async removeRate(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('ruleId', ParseUUIDPipe) ruleId: string): Promise<void> {
    await this.agents.removeNetRate(a, id, ruleId);
  }

  @Get(':id/ledger')
  ledger(@Param('id', ParseUUIDPipe) id: string) {
    return this.agents.ledger(id, 300);
  }

  /** Send an Idempotency-Key header so a double click tops up once; one is generated if absent. */
  @Post(':id/top-up')
  @HttpCode(200)
  topUp(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TopUpDto, @Headers('idempotency-key') key?: string) {
    return this.agents.topUp(a, id, dto.amountPaise, dto.note, key?.trim() || uuid7());
  }

  @Post(':id/adjust')
  @HttpCode(200)
  adjust(@CurrentUser() a: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AdjustDto, @Headers('idempotency-key') key?: string) {
    return this.agents.adjust(a, id, dto.amountPaise, dto.note, key?.trim() || uuid7());
  }
}

@Module({
  imports: [BookingModule, PaymentsModule, IdentityModule, PricingModule],
  controllers: [AgentController, AgentAdminController],
  providers: [AgentService, AgentEventsHandler],
  exports: [AgentService],
})
export class B2bAgentsModule {}
