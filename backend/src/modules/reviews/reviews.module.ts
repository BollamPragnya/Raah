import { Body, Controller, Get, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { AuditService } from '../../common/audit/audit.service';
import { CurrentUser, Public, Roles } from '../../common/auth/auth.decorators';
import { AuthUser } from '../../common/auth/auth.types';
import { AppError } from '../../common/errors/app-error';
import { DomainEvent } from '../../common/events/event-catalog';
import { uuid7 } from '../../common/ids/uuid7';
import { OnDomainEvent } from '../../common/outbox/event-handler.decorator';
import { OutboxService } from '../../common/outbox/outbox.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard';
import { BookingFacade, BookingModule } from '../booking';
import { CatalogueFacade, CatalogueModule } from '../catalogue';
import { NotificationsModule, NotificationsService } from '../notifications';
import { ReviewMediaService } from './application/review-media.service';
import { ReviewMediaController } from './presentation/review-media.controller';
import { aggregateRatingJsonLd, addRating, average, isValidRating, removeRating } from './domain/rating';

type ReviewProduct = 'PACKAGE' | 'EXPERIENCE' | 'CRUISE' | 'STAY';

class CreateReviewDto {
  @IsIn(['PACKAGE', 'EXPERIENCE', 'CRUISE', 'STAY']) productType!: ReviewProduct;
  @IsUUID() productId!: string;
  @IsInt() @Min(1) @Max(5) rating!: number;
  @IsOptional() @IsString() @MaxLength(120) title?: string;
  @IsOptional() @IsString() @MaxLength(3000) body?: string;
}

class ListReviewsDto {
  @IsIn(['PACKAGE', 'EXPERIENCE', 'CRUISE', 'STAY']) productType!: ReviewProduct;
  @IsUUID() productId!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}

class ModerateDto {
  @IsIn(['PUBLISHED', 'REJECTED']) status!: 'PUBLISHED' | 'REJECTED';
}

@Injectable()
export class ReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingFacade,
    private readonly catalogue: CatalogueFacade,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly media: ReviewMediaService,
  ) {}

  /** Only a customer who COMPLETED a trip containing the product may review it, once per booking. */
  async submit(userId: string, input: CreateReviewDto) {
    if (!isValidRating(input.rating)) throw new AppError('VALIDATION_FAILED', 'Rating must be 1-5');
    const eligible = await this.bookings.completedBookingFor(userId, input.productType, input.productId);
    if (!eligible) throw new AppError('REV_NOT_ELIGIBLE');

    let review;
    try {
      review = await this.prisma.inTransaction(async (tx) => {
        const r = await tx.review.create({ data: { id: uuid7(), userId, bookingId: eligible.bookingId, productType: input.productType, productId: input.productId, rating: input.rating, title: input.title, body: input.body } });
        await tx.ratingAggregate.upsert({
          where: { productType_productId: { productType: input.productType, productId: input.productId } },
          create: { productType: input.productType, productId: input.productId, count: 1, sum: input.rating },
          update: { count: { increment: 1 }, sum: { increment: input.rating } },
        });
        await this.outbox.publish(tx, { name: 'review.submitted', payload: { reviewId: r.id, productType: input.productType, productId: input.productId, rating: input.rating }, aggregateType: 'review', aggregateId: r.id });
        return r;
      });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') throw new AppError('CONFLICT', 'You have already reviewed this trip');
      throw err;
    }
    await this.syncCatalogue(input.productType, input.productId);
    return review;
  }

  async list(q: ListReviewsDto) {
    const [aggregate, items] = await Promise.all([
      this.prisma.ratingAggregate.findUnique({ where: { productType_productId: { productType: q.productType, productId: q.productId } } }),
      this.prisma.review.findMany({ where: { productType: q.productType, productId: q.productId, status: 'PUBLISHED' }, orderBy: { createdAt: 'desc' }, skip: ((q.page ?? 1) - 1) * 20, take: 20, select: { id: true, userId: true, rating: true, title: true, body: true, createdAt: true } }),
    ]);
    const agg = { count: aggregate?.count ?? 0, sum: aggregate?.sum ?? 0 };
    const [media, users] = await Promise.all([
      this.media.approvedFor(items.map((i) => i.id)),
      this.prisma.user.findMany({ where: { id: { in: items.map(i => i.userId) } }, select: { id: true, name: true } }),
    ]);
    const names = new Map(users.map(u => [u.id, u.name]));
    return { average: average(agg), count: agg.count, jsonLd: aggregateRatingJsonLd(agg), items: items.map(({ userId, ...i }) => ({ ...i, reviewerName: names.get(userId) || "Traveller", media: media.get(i.id) ?? [] })) };
  }

  /** Taking a review down also takes its stars out of the average. */
  /** How many published reviews there are and their average rating (the home page's trust strip). */
  async publishedSummary(): Promise<{ count: number; average: number | null }> {
    const agg = await this.prisma.review.aggregate({ where: { status: 'PUBLISHED' }, _count: { _all: true }, _avg: { rating: true } });
    return { count: agg._count._all, average: agg._avg.rating === null ? null : Math.round(agg._avg.rating * 10) / 10 };
  }

  async moderate(actor: AuthUser, id: string, status: 'PUBLISHED' | 'REJECTED') {
    const r = await this.prisma.review.findUnique({ where: { id } });
    if (!r) throw new AppError('NOT_FOUND', 'Review not found');
    if (r.status === status) return r;
    await this.prisma.inTransaction(async (tx) => {
      await tx.review.update({ where: { id }, data: { status } });
      await tx.ratingAggregate.update({
        where: { productType_productId: { productType: r.productType, productId: r.productId } },
        data: status === 'REJECTED' ? { count: { decrement: 1 }, sum: { decrement: r.rating } } : { count: { increment: 1 }, sum: { increment: r.rating } },
      });
      await this.audit.record({ actorId: actor.sub, action: 'reviews.moderate', entityType: 'review', entityId: id, before: { status: r.status }, after: { status } }, tx);
    });
    await this.syncCatalogue(r.productType as ReviewProduct, r.productId);
    return this.prisma.review.findUniqueOrThrow({ where: { id } });
  }

  async moderationQueue() {
    return this.prisma.review.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
  }

  private async syncCatalogue(productType: ReviewProduct, productId: string): Promise<void> {
    const a = await this.prisma.ratingAggregate.findUnique({ where: { productType_productId: { productType, productId } } });
    const agg = { count: a?.count ?? 0, sum: a?.sum ?? 0 };
    await this.catalogue.updateRating(productType, productId, average(agg) ?? 0, agg.count).catch(() => undefined);
  }
}

@ApiTags('reviews')
@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Public()
  @Get('reviews')
  list(@Query() q: ListReviewsDto) {
    return this.reviews.list(q);
  }

  @ApiBearerAuth()
  @Post('reviews')
  @RateLimit({ name: 'review-submit', limit: 10, windowSeconds: 3600, by: ['user'] })
  submit(@CurrentUser() user: AuthUser, @Body() dto: CreateReviewDto) {
    return this.reviews.submit(user.sub, dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER', 'SUPPORT_AGENT')
  @Get('admin/reviews')
  queue() {
    return this.reviews.moderationQueue();
  }

  @ApiBearerAuth()
  @Roles('ADMIN', 'OPS_MANAGER', 'SUPPORT_AGENT')
  @Put('admin/reviews/:id/status')
  @HttpCode(200)
  moderate(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ModerateDto) {
    return this.reviews.moderate(user, id, dto.status);
  }
}

@Injectable()
class ReviewsEventsHandler {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly bookings: BookingFacade,
  ) {}

  /** The trip is over: invite the traveller to review it. */
  @OnDomainEvent('booking.completed')
  async onCompleted(e: DomainEvent<'booking.completed'>): Promise<void> {
    await this.notifications.notify('review.invite', e.payload.userId, { ref: e.payload.ref });
  }
}

@Module({
  imports: [BookingModule, CatalogueModule, NotificationsModule],
  controllers: [ReviewsController, ReviewMediaController],
  providers: [ReviewsService, ReviewMediaService, ReviewsEventsHandler],
  exports: [ReviewsService],
})
export class ReviewsModule {}
