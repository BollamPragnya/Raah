import { Body, Controller, Get, HttpCode, Inject, Injectable, Module, OnModuleInit, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { IsInt, IsISO8601, IsObject, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { APP_CONFIG, AppConfig } from '../../config/app.config';
import { CurrentUser, OptionalAuth } from '../../common/auth/auth.decorators';
import { AuthUser } from '../../common/auth/auth.types';
import { AppError } from '../../common/errors/app-error';
import { DomainEvent } from '../../common/events/event-catalog';
import { uuid7 } from '../../common/ids/uuid7';
import { OnDomainEvent } from '../../common/outbox/event-handler.decorator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard';
import { BookingFacade, BookingModule } from '../booking';
import { CatalogueFacade, CatalogueModule } from '../catalogue';
import { CrmFacade, CrmModule } from '../crm';
import { CostResolver, CostResolverRegistry, PricingModule, QuoteItemRequest, QuoteService, ResolveContext, ResolvedCost } from '../pricing';
import { CustomisationGraph, describeChanges, normaliseSelections, perTravellerDelta, SelectionError, Selections } from './domain/customisation';

class SelectionsDto {
  @IsObject() selections!: Selections;
}

class CreateDraftDto {
  @IsUUID() packageId!: string;
  @IsOptional() @IsObject() selections?: Selections;
  @IsInt() @Min(1) @Max(20) adults: number = 2;
  @IsOptional() @IsInt() @Min(0) @Max(20) children?: number;
  @IsOptional() @IsISO8601() startDate?: string;
}

class SendDto {
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

const GRAPH_TTL_MS = 60_000;

/**
 * Package customiser. Every change re-prices through the SAME pricing engine
 * checkout uses (in-process, rules memoised, one cached graph read), so the
 * number on screen is the number that will be charged and a re-price stays
 * well under 300 ms.
 */
@Injectable()
export class CustomiserService implements CostResolver, OnModuleInit {
  readonly productTypes = ['CUSTOM_PACKAGE'] as const;
  private readonly graphs = new Map<string, { at: number; value: Awaited<ReturnType<CatalogueFacade['getCustomisablePackage']>> }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogue: CatalogueFacade,
    private readonly pricing: QuoteService,
    private readonly registry: CostResolverRegistry,
    private readonly crm: CrmFacade,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async graphFor(packageId: string) {
    const hit = this.graphs.get(packageId);
    if (hit && Date.now() - hit.at < GRAPH_TTL_MS) return hit.value;
    const value = await this.catalogue.getCustomisablePackage(packageId);
    this.graphs.set(packageId, { at: Date.now(), value });
    return value;
  }

  async options(packageId: string) {
    const pkg = await this.graphFor(packageId);
    if (!pkg) throw new AppError('NOT_FOUND', 'This package cannot be customised');
    return { packageId, title: pkg.product.title, basePricePaise: pkg.product.basePricePaise, durationDays: pkg.durationDays, days: pkg.days, slots: pkg.graph.slots };
  }

  // -- drafts ----------------------------------------------------------------------

  async create(userId: string | undefined, dto: CreateDraftDto) {
    const pkg = await this.mustGraph(dto.packageId);
    const selections = this.normalise(pkg.graph, dto.selections ?? {});
    const priced = await this.price(pkg, selections, dto.adults, dto.children ?? 0);
    const draft = await this.prisma.customisationDraft.create({
      data: {
        id: uuid7(),
        userId,
        packageId: dto.packageId,
        selections: { ...selections, __adults: dto.adults, __children: dto.children ?? 0 } as Prisma.InputJsonValue,
        travellers: dto.adults + (dto.children ?? 0),
        startDate: dto.startDate ? new Date(dto.startDate) : undefined,
        totalPaise: priced.totalPaise,
        breakdown: priced as unknown as Prisma.InputJsonValue,
      },
    });
    return this.view(draft.id, userId);
  }

  async update(userId: string | undefined, draftId: string, selections: Selections, party?: { adults?: number; children?: number }) {
    const draft = await this.own(draftId, userId);
    const pkg = await this.mustGraph(draft.packageId);
    const stored = draft.selections as Record<string, string | number>;
    const adults = party?.adults ?? Number(stored.__adults ?? 2);
    const children = party?.children ?? Number(stored.__children ?? 0);
    const chosen = this.normalise(pkg.graph, selections);
    const priced = await this.price(pkg, chosen, adults, children);
    await this.prisma.customisationDraft.update({
      where: { id: draftId },
      data: { selections: { ...chosen, __adults: adults, __children: children } as Prisma.InputJsonValue, travellers: adults + children, totalPaise: priced.totalPaise, breakdown: priced as unknown as Prisma.InputJsonValue },
    });
    return this.view(draftId, userId);
  }

  async view(draftId: string, userId: string | undefined) {
    const draft = await this.own(draftId, userId);
    const pkg = await this.mustGraph(draft.packageId);
    const { __adults, __children, ...selections } = draft.selections as Record<string, string | number>;
    return {
      id: draft.id,
      packageId: draft.packageId,
      title: pkg.product.title,
      selections,
      adults: Number(__adults ?? 2),
      children: Number(__children ?? 0),
      startDate: draft.startDate?.toISOString().slice(0, 10) ?? null,
      totalPaise: draft.totalPaise,
      breakdown: draft.breakdown,
      changes: describeChanges(pkg.graph, selections as Selections),
      status: draft.status,
    };
  }

  /** Hands the draft to a consultant as a lead, with a readable summary of what the customer changed. */
  async sendToConsultant(userId: string | undefined, draftId: string, dto: SendDto) {
    const draft = await this.own(draftId, userId);
    const view = await this.view(draftId, userId);
    const user = userId ? await this.prisma.user.findUnique({ where: { id: userId }, select: { phone: true, name: true } }) : null;
    const phone = dto.phone ?? user?.phone;
    if (!phone) throw new AppError('VALIDATION_FAILED', 'A phone number is needed so a consultant can reach you');
    const notes = [`Customised: ${view.title}`, `Party: ${view.adults} adult(s), ${view.children} child(ren)`, `Estimated total: INR ${(view.totalPaise / 100).toFixed(0)}`, ...view.changes, dto.note ? `Customer note: ${dto.note}` : ''].filter(Boolean).join('\n');
    const { leadId } = await this.crm.capture({ phone, name: user?.name ?? undefined, source: 'CUSTOMISER', destinationInterest: view.title, productType: 'PACKAGE', productId: draft.packageId, productTitle: view.title, travellers: view.adults + view.children, notes, userId });
    await this.prisma.customisationDraft.update({ where: { id: draft.id }, data: { status: 'SENT_TO_CONSULTANT', leadId } });
    return { sent: true };
  }

  // -- pricing resolver (so a draft can be booked directly) ----------------------------------

  async resolve(item: QuoteItemRequest, ctx: ResolveContext): Promise<ResolvedCost> {
    const draft = await this.own(item.productId, ctx.userId);
    const pkg = await this.mustGraph(draft.packageId);
    const { __adults, __children, ...selections } = draft.selections as Record<string, string | number>;
    const adults = Number(__adults ?? item.adults);
    const children = Number(__children ?? item.children ?? 0);
    const chosen = this.normalise(pkg.graph, selections as Selections); // re-validated: the graph may have changed since the draft was saved
    ctx.travellers = (ctx.travellers ?? 0) + adults + children;
    const costPaise = this.rawCost(pkg, chosen, adults, children);
    return {
      productType: 'CUSTOM_PACKAGE',
      pricingType: 'PACKAGE',
      productId: draft.id,
      title: `${pkg.product.title} (customised)`,
      costPaise,
      currency: pkg.product.currency,
      destinationId: pkg.product.destinationId,
      isInternational: pkg.product.isInternational,
      meta: { draftId: draft.id, packageId: draft.packageId, adults, children, departureDate: draft.startDate?.toISOString().slice(0, 10), nights: pkg.durationDays - 1, changes: describeChanges(pkg.graph, chosen), requiresOpsConfirmation: true },
    };
  }

  // -- internals ------------------------------------------------------------------------------

  private rawCost(pkg: NonNullable<Awaited<ReturnType<CustomiserService['graphFor']>>>, selections: Selections, adults: number, children: number): number {
    const perPerson = pkg.product.basePricePaise + perTravellerDelta(pkg.graph as CustomisationGraph, selections);
    return Math.max(0, perPerson * adults + Math.round((perPerson * children * this.cfg.CHILD_PRICE_BPS) / 10_000));
  }

  private async price(pkg: NonNullable<Awaited<ReturnType<CustomiserService['graphFor']>>>, selections: Selections, adults: number, children: number) {
    const breakdown = await this.pricing.priceLines([
      { lineId: '0', productType: 'PACKAGE', productId: pkg.product.id, title: pkg.product.title, costPaise: this.rawCost(pkg, selections, adults, children), destinationId: pkg.product.destinationId, isInternational: pkg.product.isInternational },
    ]);
    return { totalPaise: breakdown.totalPaise, gstPaise: breakdown.gstPaise, steps: breakdown.steps.filter((s) => s.step !== 'COST' && s.step !== 'MARKUP') };
  }

  private normalise(graph: CustomisationGraph, selections: Selections): Selections {
    try {
      return normaliseSelections(graph, selections);
    } catch (err) {
      if (err instanceof SelectionError) throw new AppError('VALIDATION_FAILED', 'Invalid selection', { issues: err.issues });
      throw err;
    }
  }

  private async mustGraph(packageId: string) {
    const pkg = await this.graphFor(packageId);
    if (!pkg) throw new AppError('NOT_FOUND', 'This package cannot be customised');
    return pkg;
  }

  private async own(draftId: string, userId: string | undefined) {
    const d = await this.prisma.customisationDraft.findUnique({ where: { id: draftId } });
    // Guests can customise; once a draft belongs to someone, only they may touch it.
    if (!d || (d.userId && d.userId !== userId)) throw new AppError('NOT_FOUND', 'Draft not found');
    return d;
  }
}

@ApiTags('customiser')
@Controller('customiser')
export class CustomiserController {
  constructor(private readonly customiser: CustomiserService) {}

  @OptionalAuth()
  @Get('packages/:id')
  options(@Param('id', ParseUUIDPipe) id: string) {
    return this.customiser.options(id);
  }

  @OptionalAuth()
  @Post('drafts')
  @RateLimit({ name: 'customiser', limit: 60, windowSeconds: 60, by: ['ip'] })
  create(@CurrentUser() user: AuthUser | undefined, @Body() dto: CreateDraftDto) {
    return this.customiser.create(user?.sub, dto);
  }

  @OptionalAuth()
  @Put('drafts/:id')
  @RateLimit({ name: 'customiser', limit: 60, windowSeconds: 60, by: ['ip'] })
  update(@CurrentUser() user: AuthUser | undefined, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SelectionsDto) {
    return this.customiser.update(user?.sub, id, dto.selections);
  }

  @OptionalAuth()
  @Get('drafts/:id')
  view(@CurrentUser() user: AuthUser | undefined, @Param('id', ParseUUIDPipe) id: string) {
    return this.customiser.view(id, user?.sub);
  }

  @ApiBearerAuth()
  @Post('drafts/:id/send-to-consultant')
  @HttpCode(200)
  send(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SendDto) {
    return this.customiser.sendToConsultant(user.sub, id, dto);
  }
}

@Injectable()
class CustomiserEventsHandler {
  constructor(
    private readonly bookings: BookingFacade,
    private readonly crm: CrmFacade,
  ) {}

  /** A customised trip is paid but its swaps still need a human to confirm availability with suppliers. */
  @OnDomainEvent('booking.confirmed')
  async onConfirmed(e: DomainEvent<'booking.confirmed'>): Promise<void> {
    const src = await this.bookings.invoiceSource(e.payload.bookingId);
    const custom = src.items.filter((i) => i.productType === 'CUSTOM_PACKAGE');
    if (custom.length === 0) return;
    const changes = custom.flatMap((i) => (i.meta.changes as string[] | undefined) ?? []);
    // Operations work on a paid booking: a task with a due date, never a sales lead that could be merged away.
    await this.crm.createOpsTask({
      kind: 'SUPPLIER_CONFIRMATION',
      title: `Confirm customised trip ${src.ref} with suppliers`,
      notes: [`Paid customised booking ${src.ref}: confirm these changes with the suppliers.`, ...changes].join('\n'),
      bookingId: src.bookingId,
      bookingRef: src.ref,
      userId: src.userId,
      phone: src.contact.phone ?? undefined,
      dueAt: new Date(Date.now() + 24 * 3_600_000),
    });
  }
}

@Module({
  imports: [CatalogueModule, PricingModule, CrmModule, BookingModule],
  controllers: [CustomiserController],
  providers: [CustomiserService, CustomiserEventsHandler],
  exports: [CustomiserService],
})
export class CustomiserModule {}
