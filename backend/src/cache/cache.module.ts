import { Global, Injectable, Logger, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

export interface CachedDriverLocation {
  driverId: string;
  bookingId: string | null;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  heading: number | null;
  speed: number | null;
  recordedAt: string;
  receivedAt: string;
}

/**
 * Latest-location cache service backed by Redis when REDIS_URL is configured,
 * with automatic in-memory Map fallback for local development and unit tests.
 */
@Injectable()
export class CacheService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CacheService.name);
  private redis: Redis | null = null;
  private readonly memoryLocations = new Map<string, CachedDriverLocation>();
  private readonly memoryDedup = new Map<string, number>();

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit() {
    const redisUrl = this.configService.get<string>('REDIS_URL');
    if (redisUrl && redisUrl.trim().length > 0) {
      try {
        this.redis = new Redis(redisUrl, {
          lazyConnect: true,
          maxRetriesPerRequest: 2,
        });
        await this.redis.connect();
        this.logger.log('Connected to Redis cache for hot latest-location storage');
      } catch (err) {
        this.logger.warn(
          `Redis unavailable (${(err as Error).message}); falling back to in-memory cache`,
        );
        if (this.redis) {
          this.redis.disconnect();
          this.redis = null;
        }
      }
    } else {
      this.logger.log('REDIS_URL not set; using in-memory latest-location cache');
    }
  }

  async onModuleDestroy() {
    if (this.redis) {
      await this.redis.quit();
      this.redis = null;
    }
  }

  getBackendType(): 'redis' | 'memory' {
    return this.redis ? 'redis' : 'memory';
  }

  async getLatestLocation(driverId: string): Promise<CachedDriverLocation | null> {
    if (this.redis) {
      const raw = await this.redis.get(`driver:latest:${driverId}`);
      return raw ? (JSON.parse(raw) as CachedDriverLocation) : null;
    }
    return this.memoryLocations.get(driverId) ?? null;
  }

  async setLatestLocation(loc: CachedDriverLocation): Promise<void> {
    if (this.redis) {
      await this.redis.set(
        `driver:latest:${loc.driverId}`,
        JSON.stringify(loc),
        'EX',
        60 * 60 * 24,
      );
      return;
    }
    this.memoryLocations.set(loc.driverId, loc);
  }

  /**
   * Returns true if this (driverId, recordedAt) key was NOT seen yet, and marks it seen.
   * Returns false if it is a duplicate.
   */
  async markAndCheckDedup(driverId: string, recordedAtIso: string): Promise<boolean> {
    const key = `loc:dedup:${driverId}:${recordedAtIso}`;
    if (this.redis) {
      const set = await this.redis.set(key, '1', 'EX', 60 * 15, 'NX');
      return set === 'OK';
    }

    const now = Date.now();
    // Periodically prune expired keys in memory
    if (this.memoryDedup.size > 5000) {
      for (const [k, exp] of this.memoryDedup.entries()) {
        if (exp < now) this.memoryDedup.delete(k);
      }
    }

    const existingExp = this.memoryDedup.get(key);
    if (existingExp && existingExp > now) {
      return false;
    }
    this.memoryDedup.set(key, now + 15 * 60 * 1000);
    return true;
  }

  async clearDriverMemory(driverId: string) {
    this.memoryLocations.delete(driverId);
  }
}

@Global()
@Module({
  providers: [CacheService],
  exports: [CacheService],
})
export class CacheModule {}

