import { RATE_LIMIT_DEFAULT, RATE_LIMIT_KILLER_SELECT } from '@mafia/shared';

export type RateLimitBucket = 'killer_select' | 'config_update' | 'default';

interface BucketConfig {
  readonly capacity: number;
  readonly refillPerWindow: number;
  readonly windowMs: number;
}

interface TokenBucketState {
  tokens: number;
  lastRefillMs: number;
}

const BUCKET_CONFIGS: Readonly<Record<RateLimitBucket, BucketConfig>> = {
  killer_select: RATE_LIMIT_KILLER_SELECT,
  config_update: { capacity: 15, refillPerWindow: 15, windowMs: 2_000 },
  default: RATE_LIMIT_DEFAULT,
};

export class RateLimiter {
  private readonly buckets = new Map<string, Partial<Record<RateLimitBucket, TokenBucketState>>>();

  constructor(private readonly nowFn: () => number = Date.now) {}

  consume(socketId: string, bucket: RateLimitBucket = 'default'): boolean {
    const config = BUCKET_CONFIGS[bucket];
    const now = this.nowFn();

    let perSocket = this.buckets.get(socketId);
    if (!perSocket) {
      perSocket = {};
      this.buckets.set(socketId, perSocket);
    }

    let state = perSocket[bucket];
    if (!state) {
      state = { tokens: config.capacity, lastRefillMs: now };
      perSocket[bucket] = state;
    } else {
      const elapsedMs = Math.max(0, now - state.lastRefillMs);
      const refilled = (elapsedMs / config.windowMs) * config.refillPerWindow;
      state.tokens = Math.min(config.capacity, state.tokens + refilled);
      state.lastRefillMs = now;
    }

    if (state.tokens < 1) {
      return false;
    }

    state.tokens -= 1;
    return true;
  }

  cleanup(socketId: string): void {
    this.buckets.delete(socketId);
  }

  size(): number {
    return this.buckets.size;
  }
}
