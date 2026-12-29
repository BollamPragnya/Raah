import { Controller, Get, Header } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from '../auth/auth.decorators';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { registry } from './metrics';

@ApiExcludeController()
@Controller()
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Public()
  @Get('health')
  health() {
    return { status: 'ok', service: 'anytymfly-backend' };
  }

  /** Readiness: dependencies reachable. */
  @Public()
  @Get('health/ready')
  async ready() {
    const [db, cache] = await Promise.all([
      this.prisma.$queryRaw`SELECT 1`.then(() => 'up', () => 'down'),
      this.redis.client.ping().then(() => (this.redis.inMemory ? 'in-memory' : 'up'), () => 'down'),
    ]);
    return { status: db === 'up' && cache !== 'down' ? 'ok' : 'degraded', db, redis: cache };
  }

  @Public()
  @Get('metrics')
  @Header('Content-Type', registry.contentType)
  metrics(): Promise<string> {
    return registry.metrics();
  }
}
