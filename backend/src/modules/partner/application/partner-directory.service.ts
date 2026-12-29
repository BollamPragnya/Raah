import { Injectable } from '@nestjs/common';
import { AuthUser } from '../../../common/auth/auth.types';
import { PrismaService } from '../../../common/prisma/prisma.service';

export interface PartnerRef {
  partnerId: string;
  name: string;
  commissionBps: number;
}

/** Read contract for payouts and the channel manager: who supplies a product and on what terms. */
@Injectable()
export class PartnerDirectory {
  constructor(private readonly prisma: PrismaService) {}

  async partnerFor(productType: string, productId: string, parentPropertyId?: string): Promise<PartnerRef | undefined> {
    const exact = await this.prisma.partnerProduct.findUnique({ where: { productType_productId: { productType, productId } }, include: { partner: true } });
    const hit = exact ?? (parentPropertyId ? await this.prisma.partnerProduct.findUnique({ where: { productType_productId: { productType: 'PROPERTY', productId: parentPropertyId } }, include: { partner: true } }) : null);
    if (!hit || hit.partner.status === 'REJECTED') return undefined;
    return { partnerId: hit.partnerId, name: hit.partner.displayName, commissionBps: hit.commissionBps ?? hit.partner.commissionBps };
  }

  /** The partner behind a signed-in partner login, or undefined. */
  async partnerIdOf(user: AuthUser): Promise<string | undefined> {
    return (await this.prisma.partnerUser.findUnique({ where: { userId: user.sub } }))?.partnerId;
  }

  async names(ids: string[]): Promise<Map<string, string>> {
    const rows = await this.prisma.partner.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } });
    return new Map(rows.map((r) => [r.id, r.displayName]));
  }

  async details(id: string) {
    return this.prisma.partner.findUnique({ where: { id }, select: { id: true, legalName: true, displayName: true, contactEmail: true, status: true, bankHolder: true, bankName: true, bankIfsc: true, bankAccountLast4: true, gstin: true } });
  }
}
