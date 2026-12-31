import { RATE_LIMIT_DEFAULT, RATE_LIMIT_KILLER_SELECT } from '@mafia/shared';

export type RateLimitBucket = 'killer_select' | 'config_update' | 'ip_entry' | 'default';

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
  ip_entry: { capacity: 50, refillPerWindow: 50, windowMs: 10_000 },
  default: RATE_LIMIT_DEFAULT,
};

export class RateLimiter {
  private readonly buckets = new Map<string, Partial<Record<RateLimitBucket, TokenBucketState>>>();

  constructor(private readonly nowFn: () => number = Date.now) {}

  consume(key: string, bucket: RateLimitBucket = 'default'): boolean {
    const config = BUCKET_CONFIGS[bucket];
    const now = this.nowFn();

    let perKey = this.buckets.get(key);
    if (!perKey) {
      perKey = {};
      this.buckets.set(key, perKey);
    }

    let state = perKey[bucket];
    if (!state) {
      state = { tokens: config.capacity, lastRefillMs: now };
      perKey[bucket] = state;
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

  cleanup(key: string): void {
    this.buckets.delete(key);
  }

  cleanupByPrefix(prefix: string): void {
    for (const key of this.buckets.keys()) {
      if (key.startsWith(prefix)) {
        this.buckets.delete(key);
      }
    }
  }

  pruneStale(maxIdleMs = 60_000): number {
    const now = this.nowFn();
    let removed = 0;
    for (const [key, perKey] of this.buckets.entries()) {
      let allStale = true;
      for (const state of Object.values(perKey)) {
        if (state && now - state.lastRefillMs <= maxIdleMs) {
          allStale = false;
          break;
        }
      }
      if (allStale) {
        this.buckets.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  size(): number {
    return this.buckets.size;
  }
}
