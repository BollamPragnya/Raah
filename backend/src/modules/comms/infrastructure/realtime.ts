import { INestApplicationContext, Injectable, Logger } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import type { ServerOptions } from 'socket.io';
import { RedisService } from '../../../common/redis/redis.service';

export const REALTIME_CHANNEL = 'realtime:events';

export interface RealtimeEvent {
  /** Room to deliver to: `staff` (the unified inbox) or `user:<id>` (one customer's chat). */
  room: string;
  event: string;
  payload: unknown;
}

/**
 * Producer side, used by the API and workers: publish to Redis, and the
 * separate realtime service fans it out to connected sockets. Publishing never
 * blocks or fails a request (a missed live push is recovered on reconnect).
 */
@Injectable()
export class RealtimePublisher {
  private readonly logger = new Logger(RealtimePublisher.name);

  constructor(private readonly redis: RedisService) {}

  async publish(event: RealtimeEvent): Promise<void> {
    // try/catch rather than only .catch(): a synchronous throw must not fail the request either.
    try {
      await this.redis.client.publish(REALTIME_CHANNEL, JSON.stringify(event));
    } catch (e) {
      this.logger.warn(`realtime publish failed: ${(e as Error).message}`);
    }
  }
}

/** Socket.IO scaled across instances with the Redis adapter. */
export class RedisIoAdapter extends IoAdapter {
  private readonly adapterConstructor: ReturnType<typeof createAdapter>;

  constructor(app: INestApplicationContext, redis: RedisService) {
    super(app);
    // Two dedicated connections that wait for Redis (not the fail-fast shared client).
    this.adapterConstructor = createAdapter(redis.duplicateForSubscriber(), redis.duplicateForSubscriber());
  }

  override createIOServer(port: number, options?: ServerOptions) {
    const server = super.createIOServer(port, options);
    server.adapter(this.adapterConstructor);
    return server;
  }
}
