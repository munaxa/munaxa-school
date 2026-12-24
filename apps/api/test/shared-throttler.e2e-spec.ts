/**
 * Integration test: the strict rate limits are counted in PostgreSQL, so two API servers
 * (two storage instances) share one count, and the block holds on both.
 *
 * Requires DATABASE_URL pointing at a migrated database. Run via `pnpm test:e2e`.
 */
import { PrismaClient } from '@prisma/client';
import { SharedThrottlerStorage } from '../src/common/shared-throttler.storage';

const prisma = new PrismaClient();

describe('Shared rate limit counter e2e', () => {
  const serverA = new SharedThrottlerStorage(prisma);
  const serverB = new SharedThrottlerStorage(prisma);
  const key = `e2e-${Date.now()}`;

  afterAll(async () => {
    await prisma.$executeRaw`DELETE FROM "RateLimitCounter" WHERE "key" LIKE ${'%' + key + '%'}`;
    serverA.onApplicationShutdown();
    serverB.onApplicationShutdown();
    await prisma.$disconnect();
  });

  it('counts attempts across servers and blocks on both once the limit is passed', async () => {
    const limit = 3;
    const hits: number[] = [];
    for (let i = 0; i < limit; i++) {
      const server = i % 2 === 0 ? serverA : serverB;
      const r = await server.increment(key, 60_000, limit, 60_000, 'default');
      hits.push(r.totalHits);
      expect(r.isBlocked).toBe(false);
    }
    expect(hits).toEqual([1, 2, 3]);

    const over = await serverB.increment(key, 60_000, limit, 60_000, 'default');
    expect(over.isBlocked).toBe(true);
    expect(over.timeToBlockExpire).toBeGreaterThan(0);

    const other = await serverA.increment(key, 60_000, limit, 60_000, 'default');
    expect(other.isBlocked).toBe(true);
    expect(other.totalHits).toBe(limit + 1);
  });

  it('starts a new window once the old one has ended', async () => {
    const k = `${key}-window`;
    await serverA.increment(k, 60_000, 5, 60_000, 'default');
    await prisma.$executeRaw`
      UPDATE "RateLimitCounter" SET "windowEndsAt" = now() - interval '1 second'
      WHERE "key" = ${'default:' + k}`;
    const r = await serverB.increment(k, 60_000, 5, 60_000, 'default');
    expect(r.totalHits).toBe(1);
  });

  it('lets attempts through again after the block ends', async () => {
    const k = `${key}-unblock`;
    for (let i = 0; i < 3; i++) await serverA.increment(k, 60_000, 2, 60_000, 'default');
    await prisma.$executeRaw`
      UPDATE "RateLimitCounter" SET "blockedUntil" = now() - interval '1 second'
      WHERE "key" = ${'default:' + k}`;
    const r = await serverB.increment(k, 60_000, 2, 60_000, 'default');
    expect(r.isBlocked).toBe(false);
    expect(r.totalHits).toBe(1);
  });

  it('keeps the general limit in memory on each server', async () => {
    const k = `${key}-general`;
    await serverA.increment(k, 60_000, 120, 60_000, 'default');
    const r = await serverB.increment(k, 60_000, 120, 60_000, 'default');
    expect(r.totalHits).toBe(1);
    const rows = await prisma.$queryRaw<unknown[]>`
      SELECT 1 FROM "RateLimitCounter" WHERE "key" = ${'default:' + k}`;
    expect(rows).toHaveLength(0);
  });
});
