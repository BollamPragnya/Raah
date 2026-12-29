import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthUser } from '../../../common/auth/auth.types';
import { AppError } from '../../../common/errors/app-error';
import { uuid7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { CrmFacade } from '../../crm';
import { randomToken } from '../../../common/crypto/hash';
import { IdentityDirectory, normalizePhone } from '../../identity';
import { callStatus, InboundMessage, ParsedWebhook, StatusUpdate, withinServiceWindow } from '../domain/whatsapp';
import { RealtimePublisher } from '../infrastructure/realtime';
import { WHATSAPP_SENDER, WhatsAppSender } from '../infrastructure/whatsapp-sender';

/** What a visitor can ask the chat about. The keys double as the CRM product type. */
export const CHAT_TOPICS = {
  PACKAGE: 'Holiday packages',
  FLIGHT: 'Flights',
  HOTEL: 'Hotels',
  CRUISE: 'Cruises',
  EXPERIENCE: 'Experiences',
  OTHER: 'Something else',
} as const;
export type ChatTopic = keyof typeof CHAT_TOPICS;

export interface ExotelCallback {
  CallSid: string;
  From: string;
  To: string;
  Direction?: string;
  Status?: string;
  CallStatus?: string;
  DialCallDuration?: string;
  Duration?: string;
  RecordingUrl?: string;
}

/**
 * One inbox for WhatsApp, live chat and calls. Each conversation is linked to
 * the customer's account and CRM lead (by phone) so a consultant sees the
 * whole history in one place.
 */
@Injectable()
export class InboxService {
  private readonly logger = new Logger(InboxService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly directory: IdentityDirectory,
    private readonly crm: CrmFacade,
    private readonly realtime: RealtimePublisher,
    @Inject(WHATSAPP_SENDER) private readonly whatsapp: WhatsAppSender,
  ) {}

  // -- WhatsApp inbound ------------------------------------------------------------

  async ingestWhatsApp(parsed: ParsedWebhook): Promise<{ stored: number; duplicates: number }> {
    let stored = 0;
    let duplicates = 0;
    for (const m of parsed.messages) (await this.storeInbound(m)) ? stored++ : duplicates++;
    for (const s of parsed.statuses) await this.applyStatus(s);
    return { stored, duplicates };
  }

  private async storeInbound(m: InboundMessage): Promise<boolean> {
    const conv = await this.conversationFor('WHATSAPP', m.from.replace(/\D/g, ''), m.from, m.name);
    try {
      const msg = await this.prisma.message.create({
        data: { id: uuid7(), conversationId: conv.id, direction: 'IN', senderType: 'CUSTOMER', body: m.text, externalId: m.externalId, createdAt: m.at, status: 'DELIVERED' },
      });
      await this.prisma.conversation.update({ where: { id: conv.id }, data: { lastMessageAt: m.at, status: 'OPEN' } });
      await this.realtime.publish({ room: 'staff', event: 'inbox:message', payload: { conversationId: conv.id, message: view(msg) } });
      return true;
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') return false; // WhatsApp redelivers: externalId is unique
      throw err;
    }
  }

  private async applyStatus(s: StatusUpdate): Promise<void> {
    const rank: Record<StatusUpdate['status'], number> = { SENT: 1, DELIVERED: 2, READ: 3, FAILED: 4 };
    const msg = await this.prisma.message.findUnique({ where: { externalId: s.externalId } });
    if (!msg) return;
    // Status callbacks can arrive out of order: never move a message backwards (READ -> DELIVERED).
    if (msg.status !== 'FAILED' && rank[s.status] <= (rank[msg.status as StatusUpdate['status']] ?? 0) && s.status !== 'FAILED') return;
    await this.prisma.message.update({ where: { id: msg.id }, data: { status: s.status } });
    await this.realtime.publish({ room: 'staff', event: 'inbox:status', payload: { conversationId: msg.conversationId, messageId: msg.id, status: s.status } });
  }

  // -- staff actions -------------------------------------------------------------------

  async list(q: { status?: string; mine?: boolean; page?: number }, actor: AuthUser) {
    return this.prisma.conversation.findMany({
      where: { status: q.status ?? 'OPEN', ...(q.mine ? { assigneeId: actor.sub } : {}) },
      orderBy: { lastMessageAt: 'desc' },
      skip: ((q.page ?? 1) - 1) * 30,
      take: 30,
      include: { messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
  }

  async messages(conversationId: string, beforeIso?: string) {
    const rows = await this.prisma.message.findMany({
      where: { conversationId, ...(beforeIso ? { createdAt: { lt: new Date(beforeIso) } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.reverse().map(view);
  }

  async reply(actor: AuthUser, conversationId: string, body: string) {
    const conv = await this.mustConversation(conversationId);
    let providerId: string | undefined;
    if (conv.channel === 'WHATSAPP') {
      const lastIn = await this.prisma.message.findFirst({ where: { conversationId, direction: 'IN' }, orderBy: { createdAt: 'desc' } });
      if (!withinServiceWindow(lastIn?.createdAt, new Date())) {
        throw new AppError('CONFLICT', 'More than 24 hours since the customer last wrote: WhatsApp only allows an approved template now', { code: 'OUTSIDE_SERVICE_WINDOW' });
      }
      providerId = (await this.whatsapp.sendText(conv.contactPhone!, body)).providerMessageId;
    }
    const msg = await this.prisma.message.create({ data: { id: uuid7(), conversationId, direction: 'OUT', senderType: 'STAFF', senderId: actor.sub, body, externalId: providerId, status: 'SENT' } });
    await this.prisma.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: msg.createdAt, assigneeId: conv.assigneeId ?? actor.sub } });
    await this.deliverLive(conv, msg);
    return view(msg);
  }

  async sendTemplate(actor: AuthUser, conversationId: string, template: string, params: string[]) {
    const conv = await this.mustConversation(conversationId);
    if (conv.channel !== 'WHATSAPP') throw new AppError('VALIDATION_FAILED', 'Templates are a WhatsApp feature');
    const sent = await this.whatsapp.sendTemplate(conv.contactPhone!, template, params);
    const msg = await this.prisma.message.create({ data: { id: uuid7(), conversationId, direction: 'OUT', senderType: 'STAFF', senderId: actor.sub, body: `[template:${template}] ${params.join(' | ')}`, externalId: sent.providerMessageId, status: 'SENT' } });
    await this.prisma.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: msg.createdAt } });
    return view(msg);
  }

  async assign(conversationId: string, assigneeId: string | null) {
    await this.prisma.conversation.update({ where: { id: conversationId }, data: { assigneeId } });
  }

  async close(conversationId: string) {
    await this.prisma.conversation.update({ where: { id: conversationId }, data: { status: 'CLOSED' } });
  }

  async link(conversationId: string, links: { leadId?: string; bookingId?: string }) {
    await this.prisma.conversation.update({ where: { id: conversationId }, data: links });
  }

  // -- live chat (customer side) ----------------------------------------------------------

  /** A signed-in customer opens (or resumes) their single open chat. */
  async openChat(userId: string) {
    const existing = await this.prisma.conversation.findFirst({ where: { channel: 'CHAT', userId, status: 'OPEN' } });
    if (existing) return { conversationId: existing.id, messages: await this.messages(existing.id) };
    const contact = await this.directory.getContact(userId);
    const conv = await this.prisma.conversation.create({ data: { id: uuid7(), channel: 'CHAT', externalId: `${userId}:${Date.now()}`, contactPhone: contact?.phone ?? undefined, userId } });
    return { conversationId: conv.id, messages: [] as ReturnType<typeof view>[] };
  }

  async customerMessage(userId: string, body: string) {
    const { conversationId } = await this.openChat(userId);
    const conv = await this.mustConversation(conversationId);
    const msg = await this.prisma.message.create({ data: { id: uuid7(), conversationId, direction: 'IN', senderType: 'CUSTOMER', senderId: userId, body: body.slice(0, 4000), status: 'DELIVERED' } });
    await this.prisma.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: msg.createdAt } });
    await this.realtime.publish({ room: 'staff', event: 'inbox:message', payload: { conversationId, message: view(msg) } });
    if (!conv.leadId && conv.contactPhone) {
      const { leadId } = await this.crm.capture({ phone: conv.contactPhone, source: 'WHATSAPP', userId, notes: `Started a live chat: ${body.slice(0, 200)}` });
      await this.prisma.conversation.update({ where: { id: conversationId }, data: { leadId } });
    }
    return view(msg);
  }

  // -- live chat without an account ---------------------------------------------------------

  /**
   * A visitor gives a name, phone and topic and the chat starts. That creates the CRM lead (so the team has a
   * request to work, not only a chat) and the inbox conversation linked to it. The returned token is the
   * visitor's key to this one chat; it is unguessable and never shown to staff.
   */
  async startGuestChat(input: { name: string; phone: string; topic: ChatTopic; message?: string; consent: boolean }) {
    const phone = normalizePhone(input.phone);
    if (!phone) throw new AppError('VALIDATION_FAILED', 'Enter a valid mobile number');
    const label = CHAT_TOPICS[input.topic];
    const name = input.name.trim();
    const first = input.message?.trim() || `Hi, I'm ${name}. I need help with ${label.toLowerCase()}.`;
    const { leadId } = await this.crm.capture({
      phone,
      name: input.name.trim(),
      source: 'WEB_FORM',
      channel: 'CHAT',
      productType: input.topic === 'OTHER' ? undefined : input.topic,
      destinationInterest: input.topic === 'OTHER' ? undefined : label,
      notes: `Live chat on the website. Topic: ${label}. First message: ${first.slice(0, 300)}`,
      consent: input.consent,
    });
    const token = `guest:${randomToken(24)}`;
    const conv = await this.prisma.conversation.create({
      data: { id: uuid7(), channel: 'CHAT', externalId: token, contactPhone: phone, contactName: input.name.trim(), topic: input.topic, leadId },
    });
    const msg = await this.prisma.message.create({ data: { id: uuid7(), conversationId: conv.id, direction: 'IN', senderType: 'CUSTOMER', body: first.slice(0, 4000), status: 'DELIVERED' } });
    // What the visitor sees next, and why the thread has a first line from the team.
    await this.prisma.message.create({ data: { id: uuid7(), conversationId: conv.id, direction: 'OUT', senderType: 'SYSTEM', body: `Thanks ${name.split(/\s+/)[0]}, our team will connect with you soon.`, status: 'DELIVERED', createdAt: new Date(msg.createdAt.getTime() + 1) } });
    await this.realtime.publish({ room: 'staff', event: 'inbox:message', payload: { conversationId: conv.id, message: view(msg) } });
    return { token, ...(await this.guestChat(token)) };
  }

  async guestChat(token: string) {
    const conv = await this.guestConversation(token);
    // The widget keeps its message box locked until a consultant has written, so nobody types into an unattended chat.
    const staffJoined = (await this.prisma.message.count({ where: { conversationId: conv.id, senderType: 'STAFF' } })) > 0;
    return { name: conv.contactName, topic: conv.topic, status: conv.status, staffJoined, messages: await this.messages(conv.id) };
  }

  /** Other conversations from the same phone number, newest first: one person, several enquiries. */
  async related(conversationId: string) {
    const conv = await this.mustConversation(conversationId);
    if (!conv.contactPhone) return [];
    return this.prisma.conversation.findMany({
      where: { contactPhone: conv.contactPhone, id: { not: conv.id } },
      orderBy: { lastMessageAt: 'desc' },
      take: 10,
      select: { id: true, channel: true, topic: true, status: true, leadId: true, lastMessageAt: true },
    });
  }

  async guestMessage(token: string, body: string) {
    const conv = await this.guestConversation(token);
    if (conv.status !== 'OPEN') throw new AppError('CONFLICT', 'This chat has ended. Start a new one to keep talking to us.');
    const msg = await this.prisma.message.create({ data: { id: uuid7(), conversationId: conv.id, direction: 'IN', senderType: 'CUSTOMER', body: body.slice(0, 4000), status: 'DELIVERED' } });
    await this.prisma.conversation.update({ where: { id: conv.id }, data: { lastMessageAt: msg.createdAt } });
    await this.realtime.publish({ room: 'staff', event: 'inbox:message', payload: { conversationId: conv.id, message: view(msg) } });
    return view(msg);
  }

  private async guestConversation(token: string) {
    const conv = token.startsWith('guest:') ? await this.prisma.conversation.findUnique({ where: { channel_externalId: { channel: 'CHAT', externalId: token } } }) : null;
    if (!conv) throw new AppError('NOT_FOUND', 'Chat not found');
    return conv;
  }

  /** Customer sockets for chat are scoped to their own user room. */
  private async deliverLive(conv: { id: string; channel: string; userId: string | null }, msg: Prisma.MessageGetPayload<object>): Promise<void> {
    await this.realtime.publish({ room: 'staff', event: 'inbox:message', payload: { conversationId: conv.id, message: view(msg) } });
    if (conv.channel === 'CHAT' && conv.userId) await this.realtime.publish({ room: `user:${conv.userId}`, event: 'chat:message', payload: view(msg) });
  }

  // -- calls (Exotel) -------------------------------------------------------------------

  async recordCall(cb: ExotelCallback): Promise<{ id: string; leadId?: string; duplicate: boolean }> {
    const direction = /outbound/i.test(cb.Direction ?? '') ? 'OUT' : 'IN';
    const status = callStatus(cb.CallStatus ?? cb.Status ?? '');
    const customerPhone = direction === 'IN' ? cb.From : cb.To;
    const duration = Number(cb.DialCallDuration ?? cb.Duration ?? 0) || 0;

    try {
      const call = await this.prisma.callLog.create({
        data: { id: uuid7(), externalId: cb.CallSid, direction, fromPhone: cb.From, toPhone: cb.To, status, durationSec: duration, recordingUrl: cb.RecordingUrl },
      });
      let leadId: string | undefined;
      // A customer who rang and was not picked up must not be lost: that is a lead.
      if (direction === 'IN' && status === 'MISSED') {
        leadId = (await this.crm.capture({ phone: customerPhone, source: 'MISSED_CALL', notes: 'Missed call: call back as soon as possible' }).catch(() => undefined))?.leadId;
        if (leadId) await this.prisma.callLog.update({ where: { id: call.id }, data: { leadId } });
        await this.realtime.publish({ room: 'staff', event: 'call:missed', payload: { phone: customerPhone, leadId } });
      }
      return { id: call.id, leadId, duplicate: false };
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') {
        // Exotel sends a callback per state change: a repeat can carry the recording that was missing before.
        const existing = await this.prisma.callLog.update({ where: { externalId: cb.CallSid }, data: { ...(cb.RecordingUrl ? { recordingUrl: cb.RecordingUrl } : {}), ...(duration ? { durationSec: duration } : {}) } });
        return { id: existing.id, duplicate: true };
      }
      throw err;
    }
  }

  callsFor(phone: string) {
    return this.prisma.callLog.findMany({ where: { OR: [{ fromPhone: phone }, { toPhone: phone }] }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  // -- internals -------------------------------------------------------------------------

  /** Find-or-create the conversation for a channel + external id; links user and lead by phone. */
  private async conversationFor(channel: 'WHATSAPP' | 'CHAT', externalId: string, phone: string, name?: string) {
    const existing = await this.prisma.conversation.findUnique({ where: { channel_externalId: { channel, externalId } } });
    if (existing) return existing;
    const user = await this.directory.findByPhone(phone);
    const { leadId } = await this.crm.capture({ phone, name: name ?? user?.name ?? undefined, source: 'WHATSAPP', userId: user?.userId }).catch(() => ({ leadId: undefined }));
    try {
      return await this.prisma.conversation.create({ data: { id: uuid7(), channel, externalId, contactPhone: phone, userId: user?.userId, leadId } });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') return this.prisma.conversation.findUniqueOrThrow({ where: { channel_externalId: { channel, externalId } } });
      throw err;
    }
  }

  private async mustConversation(id: string) {
    const c = await this.prisma.conversation.findUnique({ where: { id } });
    if (!c) throw new AppError('NOT_FOUND', 'Conversation not found');
    return c;
  }
}

function view(m: { id: string; direction: string; senderType: string; body: string; status: string; createdAt: Date }) {
  return { id: m.id, direction: m.direction, from: m.senderType, body: m.body, status: m.status, at: m.createdAt };
}
