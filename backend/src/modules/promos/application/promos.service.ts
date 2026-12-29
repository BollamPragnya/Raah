import { Injectable } from '@nestjs/common';
import type { PromoSlide } from '@prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { MediaService, type MediaView } from '../../catalogue';
import { isOn, MAX_ON, statusOf, type Perk } from '../domain/slide';

export interface PromoSlideInput {
  title: string;
  badge: string;
  headline: string;
  subline?: string;
  highlightPrefix?: string;
  highlightText: string;
  perks: Perk[];
  ctaLabel: string;
  ctaUrl: string;
  photoMediaId: string;
  startsAt?: string;
  endsAt?: string | null;
  active?: boolean;
}

const clean = (v?: string | null) => v?.trim() || null;

@Injectable()
export class PromosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly media: MediaService,
  ) {}

  /** What the storefront shows: switched on, inside its dates, in the order staff set. */
  async listLive() {
    const now = new Date();
    const rows = await this.prisma.promoSlide.findMany({
      where: { active: true, startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      take: MAX_ON,
    });
    const photos = await this.media.resolve(rows.map((r) => r.photoMediaId));
    return rows.map((r) => ({
      id: r.id,
      badge: r.badge,
      headline: r.headline,
      subline: r.subline,
      highlightPrefix: r.highlightPrefix,
      highlightText: r.highlightText,
      perks: r.perks as unknown as Perk[],
      ctaLabel: r.ctaLabel,
      ctaUrl: r.ctaUrl,
      photo: photos.get(r.photoMediaId) ?? null,
    }));
  }

  async list() {
    const rows = await this.prisma.promoSlide.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
    const photos = await this.media.resolve(rows.map((r) => r.photoMediaId));
    return rows.map((r) => this.adminView(r, photos.get(r.photoMediaId) ?? null));
  }

  async create(actor: AuthUser, input: PromoSlideInput) {
    const data = this.data(input);
    await this.assertRoom(null, data);
    const last = await this.prisma.promoSlide.aggregate({ _max: { sortOrder: true } });
    const row = await this.prisma.promoSlide.create({ data: { id: uuid7(), ...data, sortOrder: (last._max.sortOrder ?? -1) + 1 } });
    await this.audit.record({ actorId: actor.sub, action: 'promos.create', entityType: 'promo_slide', entityId: row.id, after: data });
    return { id: row.id };
  }

  async update(actor: AuthUser, id: string, input: PromoSlideInput) {
    const before = await this.find(id);
    const data = this.data(input);
    await this.assertRoom(id, data);
    await this.prisma.promoSlide.update({ where: { id }, data });
    await this.audit.record({ actorId: actor.sub, action: 'promos.update', entityType: 'promo_slide', entityId: id, before, after: data });
    return { id };
  }

  async setActive(actor: AuthUser, id: string, active: boolean) {
    const before = await this.find(id);
    await this.assertRoom(id, { active, startsAt: before.startsAt, endsAt: before.endsAt });
    await this.prisma.promoSlide.update({ where: { id }, data: { active } });
    await this.audit.record({ actorId: actor.sub, action: 'promos.active', entityType: 'promo_slide', entityId: id, before: { active: before.active }, after: { active } });
    return { id, active };
  }

  async remove(actor: AuthUser, id: string) {
    const before = await this.find(id);
    await this.prisma.promoSlide.delete({ where: { id } });
    await this.audit.record({ actorId: actor.sub, action: 'promos.delete', entityType: 'promo_slide', entityId: id, before });
    return { id };
  }

  /** The order of the ids given becomes the order in the popup. */
  async reorder(actor: AuthUser, ids: string[]) {
    await this.prisma.$transaction(ids.map((id, sortOrder) => this.prisma.promoSlide.updateMany({ where: { id }, data: { sortOrder } })));
    await this.audit.record({ actorId: actor.sub, action: 'promos.reorder', entityType: 'promo_slide', entityId: 'all', after: { ids } });
    return { ok: true };
  }

  /** A visitor saw the popup slide or clicked its button. Counts only, nothing about the visitor is stored. */
  async recordEvent(id: string, type: 'view' | 'click') {
    await this.prisma.promoSlide.updateMany({ where: { id }, data: type === 'view' ? { views: { increment: 1 } } : { clicks: { increment: 1 } } });
    return { ok: true };
  }

  private async find(id: string): Promise<PromoSlide> {
    const row = await this.prisma.promoSlide.findUnique({ where: { id } });
    if (!row) throw new AppError('NOT_FOUND', 'Popup slide not found');
    return row;
  }

  private data(input: PromoSlideInput) {
    const startsAt = input.startsAt ? new Date(input.startsAt) : new Date();
    const endsAt = input.endsAt ? new Date(input.endsAt) : null;
    if (endsAt && endsAt <= startsAt) throw new AppError('VALIDATION_FAILED', 'The end date must be after the start date');
    return {
      title: input.title.trim(),
      badge: input.badge.trim(),
      headline: input.headline.trim(),
      subline: clean(input.subline),
      highlightPrefix: clean(input.highlightPrefix),
      highlightText: input.highlightText.trim(),
      perks: input.perks.map((p) => ({ icon: p.icon, title: p.title.trim(), value: p.value.trim() })),
      ctaLabel: input.ctaLabel.trim(),
      ctaUrl: input.ctaUrl.trim(),
      photoMediaId: input.photoMediaId,
      startsAt,
      endsAt,
      active: input.active ?? true,
    };
  }

  /** The popup carries at most MAX_ON slides, so switching one on (or saving one that is on) needs a free place. */
  private async assertRoom(selfId: string | null, next: { active: boolean; startsAt: Date; endsAt: Date | null }) {
    if (!isOn(next)) return;
    const others = await this.prisma.promoSlide.findMany({ where: { active: true, ...(selfId ? { id: { not: selfId } } : {}) }, select: { active: true, startsAt: true, endsAt: true } });
    if (others.filter((o) => isOn(o)).length >= MAX_ON) throw new AppError('VALIDATION_FAILED', `Only ${MAX_ON} popup slides can be on at once. Turn one off first.`);
  }

  private adminView(r: PromoSlide, photo: MediaView | null) {
    return { ...r, perks: r.perks as unknown as Perk[], photo, status: statusOf(r) };
  }
}
