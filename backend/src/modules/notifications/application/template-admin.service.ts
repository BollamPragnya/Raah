import { Injectable } from '@nestjs/common';
import { AuditService } from '../../../common/audit/audit.service';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { NotificationChannel } from '../../../common/queue/jobs';
import { extractVariables, render, TemplateRenderError } from '../domain/render';

export interface TemplateInput {
  key: string;
  channel: NotificationChannel;
  locale?: string;
  subject?: string;
  body: string;
  dltTemplateId?: string;
}

/** Templates are append-only versions: editing creates version N+1 so past sends stay explainable. */
@Injectable()
export class TemplateAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(actor: AuthUser, input: TemplateInput) {
    const locale = input.locale ?? 'en';
    if (input.channel === 'SMS' && !input.dltTemplateId) throw new AppError('VALIDATION_FAILED', 'SMS templates need a DLT-approved template id');
    if (input.channel === 'EMAIL' && !input.subject) throw new AppError('VALIDATION_FAILED', 'Email templates need a subject');
    extractVariables(input.body); // syntax sanity

    const last = await this.prisma.notificationTemplate.findFirst({ where: { key: input.key, channel: input.channel, locale }, orderBy: { version: 'desc' } });
    const row = await this.prisma.inTransaction(async (tx) => {
      if (last) await tx.notificationTemplate.updateMany({ where: { key: input.key, channel: input.channel, locale, active: true }, data: { active: false } });
      const created = await tx.notificationTemplate.create({
        data: { id: uuid7(), ...input, locale, version: (last?.version ?? 0) + 1, createdBy: actor.sub },
      });
      await this.audit.record({ actorId: actor.sub, action: 'notifications.template.create', entityType: 'notification_template', entityId: created.id, before: last, after: created }, tx);
      return created;
    });
    return row;
  }

  /** Roll back by re-activating an older version. */
  async activate(actor: AuthUser, id: string) {
    const target = await this.prisma.notificationTemplate.findUnique({ where: { id } });
    if (!target) throw new AppError('NOT_FOUND', 'Template not found');
    await this.prisma.inTransaction(async (tx) => {
      await tx.notificationTemplate.updateMany({ where: { key: target.key, channel: target.channel, locale: target.locale }, data: { active: false } });
      await tx.notificationTemplate.update({ where: { id }, data: { active: true } });
      await this.audit.record({ actorId: actor.sub, action: 'notifications.template.activate', entityType: 'notification_template', entityId: id, after: { version: target.version } }, tx);
    });
  }

  list(key?: string) {
    return this.prisma.notificationTemplate.findMany({ where: key ? { key } : undefined, orderBy: [{ key: 'asc' }, { channel: 'asc' }, { version: 'desc' }], take: 500 });
  }

  /** Preview with sample data exactly as it would render for a customer. */
  async preview(input: { body: string; subject?: string; channel: NotificationChannel; data: Record<string, unknown> }) {
    try {
      return {
        subject: input.subject ? render(input.subject, input.data) : undefined,
        text: render(input.body, input.data),
        html: input.channel === 'EMAIL' ? render(input.body, input.data, { html: true }).replace(/\n/g, '<br>') : undefined,
        variables: extractVariables(input.body),
      };
    } catch (err) {
      if (err instanceof TemplateRenderError) throw new AppError('VALIDATION_FAILED', err.message, { missing: err.missing });
      throw err;
    }
  }
}
