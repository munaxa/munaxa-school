import { Logger, type OnApplicationShutdown } from '@nestjs/common';
import { ThrottlerStorageService, type ThrottlerStorage } from '@nestjs/throttler';
import type { PrismaClient } from '@prisma/client';

/** What `increment` answers (the package does not export the record type by name). */
type ThrottlerStorageRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>;

/**
 * Routes with a limit at or below this (the sign-in, password and invite routes) are counted
 * in the database, so every API server shares one count. The general limit stays in memory.
 */
export const SHARED_LIMIT_MAX = 60;

/** Old counter rows are swept on about one call in this many. */
const SWEEP_EVERY = 500;

type CounterRow = { hits: number; windowEndsAt: Date; blockedUntil: Date | null };

/**
 * Throttler storage that keeps the strict limits in Postgres (`RateLimitCounter`) so a
 * person cannot multiply their sign-in attempts by the number of API servers. Each call is
 * one atomic upsert: a fixed window of `ttl`, and once the count passes `limit` the key is
 * blocked for `blockDuration`, like the in-memory storage. If the database cannot be reached
 * the call falls back to the in-memory count for this server.
 */
export class SharedThrottlerStorage implements ThrottlerStorage, OnApplicationShutdown {
  private readonly logger = new Logger(SharedThrottlerStorage.name);
  private readonly memory = new ThrottlerStorageService();

  constructor(private readonly prisma: PrismaClient) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    if (limit > SHARED_LIMIT_MAX) {
      return this.memory.increment(key, ttl, limit, blockDuration, throttlerName);
    }
    try {
      return await this.incrementShared(`${throttlerName}:${key}`, ttl, limit, blockDuration);
    } catch (error) {
      this.logger.warn(
        `Shared rate limit unavailable, counting on this server only: ${(error as Error).message}`,
      );
      return this.memory.increment(key, ttl, limit, blockDuration, throttlerName);
    }
  }

  private async incrementShared(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
  ): Promise<ThrottlerStorageRecord> {
    const ttlMs = Math.max(1, Math.round(ttl));
    const blockMs = Math.max(0, Math.round(blockDuration));
    const rows = await this.prisma.$queryRaw<CounterRow[]>`
      INSERT INTO "RateLimitCounter" AS c ("key", "hits", "windowEndsAt", "blockedUntil")
      VALUES (${key}, 1, now() + make_interval(secs => ${ttlMs}::double precision / 1000), NULL)
      ON CONFLICT ("key") DO UPDATE SET
        "hits" = CASE
          WHEN c."blockedUntil" > now() THEN c."hits"
          WHEN c."blockedUntil" IS NOT NULL OR c."windowEndsAt" <= now() THEN 1
          ELSE c."hits" + 1
        END,
        "windowEndsAt" = CASE
          WHEN c."blockedUntil" > now() THEN c."windowEndsAt"
          WHEN c."blockedUntil" IS NOT NULL OR c."windowEndsAt" <= now()
            THEN now() + make_interval(secs => ${ttlMs}::double precision / 1000)
          ELSE c."windowEndsAt"
        END,
        "blockedUntil" = CASE WHEN c."blockedUntil" > now() THEN c."blockedUntil" ELSE NULL END
      RETURNING "hits", "windowEndsAt", "blockedUntil"
    `;
    let row = rows[0]!;
    if (row.blockedUntil === null && row.hits > limit) {
      const blocked = await this.prisma.$queryRaw<CounterRow[]>`
        UPDATE "RateLimitCounter"
        SET "blockedUntil" = now() + make_interval(secs => ${blockMs}::double precision / 1000)
        WHERE "key" = ${key} AND "blockedUntil" IS NULL
        RETURNING "hits", "windowEndsAt", "blockedUntil"
      `;
      row = blocked[0] ?? row;
    }
    if (Math.random() * SWEEP_EVERY < 1) void this.sweep();

    const now = Date.now();
    const blockedUntil = row.blockedUntil?.getTime() ?? 0;
    return {
      totalHits: row.hits,
      timeToExpire: Math.ceil((row.windowEndsAt.getTime() - now) / 1000),
      isBlocked: blockedUntil > now,
      timeToBlockExpire: Math.max(0, Math.ceil((blockedUntil - now) / 1000)),
    };
  }

  /** Removes counters whose window and block both ended over an hour ago. */
  async sweep(): Promise<void> {
    try {
      await this.prisma.$executeRaw`
        DELETE FROM "RateLimitCounter"
        WHERE "windowEndsAt" < now() - interval '1 hour'
          AND ("blockedUntil" IS NULL OR "blockedUntil" < now() - interval '1 hour')
      `;
    } catch (error) {
      this.logger.warn(`Could not clear old rate limit counters: ${(error as Error).message}`);
    }
  }

  onApplicationShutdown(): void {
    this.memory.onApplicationShutdown();
  }
}
