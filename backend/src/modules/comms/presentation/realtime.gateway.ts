import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConnectedSocket, MessageBody, OnGatewayConnection, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { loadConfig } from '../../../config/app.config';
import { AuthUser, hasAnyRole } from '../../../common/auth/auth.types';
import { JwtKeys } from '../../../common/auth/jwt-keys';
import { RedisService } from '../../../common/redis/redis.service';
import { InboxService } from '../application/inbox.service';
import { REALTIME_CHANNEL, RealtimeEvent } from '../infrastructure/realtime';

const STAFF_ROLES = ['ADMIN', 'OPS_MANAGER', 'CONSULTANT', 'SUPPORT_AGENT'] as const;

/** Which rooms a verified user may be in. Pure, so it is testable without sockets. */
export function roomsFor(user: AuthUser): string[] {
  const rooms = [`user:${user.sub}`];
  if (user.kind === 'staff' && hasAnyRole(user, STAFF_ROLES)) rooms.push('staff');
  return rooms;
}

export function tokenFromHandshake(handshake: { auth?: Record<string, unknown>; headers?: Record<string, unknown> }): string | undefined {
  const fromAuth = handshake.auth?.token;
  if (typeof fromAuth === 'string' && fromAuth) return fromAuth;
  const header = handshake.headers?.authorization;
  return typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : undefined;
}

/**
 * Realtime service (own process, scaled separately): authenticated Socket.IO
 * with a Redis adapter. The API never talks to sockets directly; it publishes
 * to Redis and this service delivers.
 */
@WebSocketGateway({ cors: { origin: loadConfig().corsOrigins, credentials: true }, transports: ['websocket', 'polling'] })
@Injectable()
export class RealtimeGateway implements OnGatewayConnection, OnModuleInit {
  private readonly logger = new Logger(RealtimeGateway.name);
  @WebSocketServer() server!: Server;

  constructor(
    private readonly keys: JwtKeys,
    private readonly redis: RedisService,
    private readonly inbox: InboxService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    const token = tokenFromHandshake(client.handshake as never);
    if (!token) return void client.disconnect(true);
    try {
      const user = await this.keys.verifyAccessToken(token);
      client.data.user = user;
      for (const room of roomsFor(user)) await client.join(room);
    } catch {
      client.emit('error', { code: 'UNAUTHENTICATED' });
      client.disconnect(true);
    }
  }

  /** Customer sends a chat message over the socket; persisted exactly like the HTTP route. */
  @SubscribeMessage('chat:send')
  async onChat(@ConnectedSocket() client: Socket, @MessageBody() body: { text?: string }) {
    const user = client.data.user as AuthUser | undefined;
    if (!user || typeof body?.text !== 'string' || !body.text.trim()) return { ok: false };
    const message = await this.inbox.customerMessage(user.sub, body.text);
    return { ok: true, message };
  }

  /** Bridge: Redis pub/sub -> this instance's sockets (the adapter then spans instances). */
  onModuleInit(): void {
    const sub = this.redis.duplicateForSubscriber();
    void sub.subscribe(REALTIME_CHANNEL);
    sub.on('message', (_channel, raw) => {
      try {
        const e = JSON.parse(raw) as RealtimeEvent;
        this.server.to(e.room).emit(e.event, e.payload);
      } catch (err) {
        this.logger.warn(`bad realtime message: ${(err as Error).message}`);
      }
    });
  }
}
