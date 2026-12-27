import { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../../prisma/prisma.service';
import {
  BusDirections,
  MAX_ROUTES_PER_BUS_DAY,
  MAX_ROUTES_PER_SCHOOL_DAY,
  MIN_ROUTE_GAP_MS,
  type RouteCounter,
} from './bus-directions';

/** A counter like the database one, over a clock the test moves. */
function memoryCounter(clock: { now: number }): RouteCounter {
  const rows = new Map<string, { hits: number; endsAt: number }>();
  return (key, windowMs) => {
    const row = rows.get(key);
    if (!row || row.endsAt <= clock.now) {
      rows.set(key, { hits: 1, endsAt: clock.now + windowMs });
      return Promise.resolve(1);
    }
    row.hits += 1;
    return Promise.resolve(row.hits);
  };
}

const off = () => new BusDirections(new ConfigService({}), {} as PrismaService);

describe('Driver app directions', () => {
  it('is off unless BUS_DIRECTIONS is 1', async () => {
    const d = off();
    expect(d.available).toBe(false);
    await expect(
      d.route({ lat: 31.95, lng: 35.91 }, [{ key: 'a', lat: 31.96, lng: 35.9 }]),
    ).resolves.toBeNull();
  });

  it('spaces requests out and caps them per bus and day, across trips', async () => {
    const clock = { now: Date.UTC(2026, 11, 28, 5, 0) };
    const d = off().withCounter(memoryCounter(clock));
    const bus = { tenantId: 'school', busId: 'bus-1' };
    const at = () => new Date(clock.now);
    expect(await d.allow(bus, at())).toBe('ok');
    clock.now += 1_000;
    expect(await d.allow(bus, at())).toBe('too_soon');
    let ok = 1;
    for (let i = 0; i < MAX_ROUTES_PER_BUS_DAY + 5; i++) {
      clock.now += MIN_ROUTE_GAP_MS;
      if ((await d.allow(bus, at())) === 'ok') ok++;
    }
    // Ending and starting trips changes nothing: the count is per bus.
    expect(ok).toBe(MAX_ROUTES_PER_BUS_DAY);
    clock.now += MIN_ROUTE_GAP_MS;
    expect(await d.allow(bus, at())).toBe('too_many');
    // Another bus has its own allowance; the next day starts again.
    expect(await d.allow({ tenantId: 'school', busId: 'bus-2' }, at())).toBe('ok');
    clock.now += 24 * 3_600_000;
    expect(await d.allow(bus, at())).toBe('ok');
  });

  it('caps a school per day whatever the number of buses', async () => {
    const clock = { now: Date.UTC(2026, 11, 28, 5, 0) };
    const d = off().withCounter(memoryCounter(clock));
    let ok = 0;
    for (let i = 0; i < MAX_ROUTES_PER_SCHOOL_DAY + 10; i++) {
      const at = new Date(clock.now);
      if ((await d.allow({ tenantId: 'school', busId: `bus-${i}` }, at)) === 'ok') ok++;
    }
    expect(ok).toBe(MAX_ROUTES_PER_SCHOOL_DAY);
  });

  it('asks nothing when the count cannot be read', async () => {
    const d = off().withCounter(() => Promise.reject(new Error('db down')));
    expect(await d.allow({ tenantId: 'school', busId: 'bus-1' })).toBe('too_many');
  });
});
