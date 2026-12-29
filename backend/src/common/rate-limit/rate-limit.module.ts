import { Global, Module } from '@nestjs/common';
import { RateLimitGuard } from './rate-limit.guard';
import { SlidingWindowLimiter } from './sliding-window.limiter';

@Global()
@Module({ providers: [SlidingWindowLimiter, RateLimitGuard], exports: [SlidingWindowLimiter, RateLimitGuard] })
export class RateLimitModule {}
