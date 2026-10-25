import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { createClient } from 'redis';
import { createHash } from 'node:crypto';
import { setTimeout, clearTimeout } from 'node:timers';
import { fail } from './db';

// Opt-in local experiments. PostgreSQL remains the sole booking authority.
@Injectable()
export class RedisExperiments implements OnModuleDestroy {
  readonly cacheEnabled = process.env.CATALOG_CACHE === 'redis';
  readonly limiterEnabled = process.env.HOLD_LIMITER === 'redis';
  private readonly client;
  private readonly budgetMs = 75;
  private readonly ttlMs = 5000;
  constructor() {
    if (this.cacheEnabled || this.limiterEnabled) {
      if (!process.env.REDIS_URL) throw new Error('REDIS_URL required for Redis experiments');
      this.client = createClient({
        url: process.env.REDIS_URL,
        disableOfflineQueue: true,
        socket: { connectTimeout: 100, reconnectStrategy: () => 250 },
      });
      this.client.on('error', () => undefined);
      void this.client.connect().catch(() => undefined);
    }
  }
  private async bounded<T>(work: () => Promise<T>): Promise<T | undefined> {
    if (!this.client?.isReady) return undefined;
    let timer: ReturnType<typeof setTimeout> | number | undefined;
    try {
      return await Promise.race([
        work(),
        new Promise<undefined>((resolve) => {
          timer = setTimeout(resolve, this.budgetMs);
        }),
      ]);
    } catch {
      return undefined;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  async catalog(path: string, load: () => Promise<any>, report: (status: string) => void) {
    if (!this.cacheEnabled) {
      report('disabled');
      return load();
    }
    const generation = await this.bounded(() => this.client!.get('tf:catalog:v1:generation'));
    if (generation === undefined) {
      report('bypass');
      return load();
    }
    const key = `tf:catalog:v1:${generation ?? '0'}:${createHash('sha256').update(path).digest('hex')}`;
    const hit = await this.bounded(() => this.client!.get(key));
    if (hit) {
      try {
        const entry = JSON.parse(hit);
        if (
          Number.isFinite(entry.until) &&
          Date.now() < entry.until &&
          entry.until <= Date.now() + this.ttlMs
        ) {
          report('hit');
          return entry.body;
        }
      } catch {
        /* Corrupt cache is a miss; never a failed catalog request. */
      }
    }
    // Bound age from BEFORE the DB read, including a delayed fill or command.
    const until = Date.now() + this.ttlMs;
    const body = await load();
    if (Date.now() < until)
      await this.bounded(() =>
        this.client!.set(key, JSON.stringify({ until, body }), { PXAT: until }),
      );
    report(hit === undefined ? 'bypass' : 'miss');
    return body;
  }
  async invalidate() {
    if (this.cacheEnabled) await this.bounded(() => this.client!.incr('tf:catalog:v1:generation'));
    // Failed invalidation is bounded by entry age; admin's committed DB change stays successful.
  }
  async limit(buyerId: string) {
    if (!this.limiterEnabled) return 'disabled';
    const limit = Number(process.env.HOLD_LIMIT_COUNT || 10);
    const windowMs = Number(process.env.HOLD_LIMIT_WINDOW_MS || 1000);
    if (!Number.isInteger(limit) || limit < 1 || !Number.isInteger(windowMs) || windowMs < 100)
      throw new Error('Invalid experimental rate settings');
    const result = (await this.bounded(() =>
      this.client!.eval(
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end; return {n,redis.call('PTTL',KEYS[1])}",
        { keys: [`tf:limit:v1:hold:buyer:${buyerId}`], arguments: [String(windowMs)] },
      ),
    )) as number[] | undefined;
    if (!result) return 'fail-open';
    if (result[0] > limit)
      fail(429, 'RATE_LIMITED', 'Experimental hold request limit reached.', {
        retry_after_seconds: Math.max(1, Math.ceil(result[1] / 1000)),
      });
    return 'allowed';
  }
  async onModuleDestroy() {
    if (this.client?.isOpen) this.client.destroy();
  }
}
