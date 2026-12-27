import { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../../prisma/prisma.service';
import type { RouteCounter } from '../bus-trips/bus-directions';
import {
  applySavedOrder,
  homeKey,
  morningFromOptimized,
  pressCostUsd,
  roadChunks,
  routeOrder,
  sameSet,
  type OrderPoint,
} from './route-order.logic';
import { MAX_DRAWS_PER_SCHOOL_DAY, MIN_DRAW_GAP_MS, RoutePlanner } from './route-planner';

const school = { lat: 31.95, lng: 35.91 };
/** A point `km` kilometres north of the school. */
const north = (key: string, km: number): OrderPoint => ({
  key,
  lat: school.lat + km / 111.195,
  lng: school.lng,
});

describe('route order rules', () => {
  it('keeps the saved order and places a new home where it adds the least distance', () => {
    const points = [north('far', 6), north('mid', 4), north('near', 2), north(homeKey('new'), 3)];
    const out = applySavedOrder(['far', 'mid', 'near'], points, school);
    expect(out.keys).toEqual(['far', 'mid', homeKey('new'), 'near']);
    expect(out.added).toEqual([homeKey('new')]);
    expect(out.removed).toEqual([]);
  });

  it('drops points no longer on the route and says how many', () => {
    const out = applySavedOrder(
      ['far', homeKey('gone'), 'near'],
      [north('far', 6), north('near', 2)],
      school,
    );
    expect(out.keys).toEqual(['far', 'near']);
    expect(out.removed).toEqual([homeKey('gone')]);
  });

  it('puts a new point beyond the far end first, and next to the school last', () => {
    const points = [north('a', 4), north('b', 2), north('x', 9), north('y', 0.5)];
    expect(applySavedOrder(['a', 'b'], points, school).keys).toEqual(['x', 'a', 'b', 'y']);
  });

  it('uses the straight-line plan with no saved order, and puts unplaced stops last', () => {
    const stops = [
      { id: 's1', sequence: 1, lat: north('', 5).lat, lng: school.lng },
      { id: 's2', sequence: 2, lat: null, lng: null },
    ];
    const homes = [{ studentId: 'h1', lat: north('', 4).lat, lng: school.lng }];
    expect(routeOrder(stops, homes, null, school)).toEqual(['s1', homeKey('h1'), 's2']);
    expect(routeOrder(stops, homes, [homeKey('h1'), 's1'], school)).toEqual([
      homeKey('h1'),
      's1',
      's2',
    ]);
  });

  it("turns Amazon's order from the school into the morning pickup order", () => {
    const points = [north('a', 1), north('b', 2), north('c', 3)];
    // Amazon lists the origin too; unknown ids are ignored.
    expect(morningFromOptimized(['origin', 'a', 'b', 'c'], points)).toEqual(['c', 'b', 'a']);
    expect(morningFromOptimized(['b', 'a'], points)).toEqual(['c', 'a', 'b']);
  });

  it('refuses a save that is not exactly the route', () => {
    const points = [north('a', 1), north('b', 2)];
    expect(sameSet(['b', 'a'], points)).toBe(true);
    expect(sameSet(['a'], points)).toBe(false);
    expect(sameSet(['a', 'a'], points)).toBe(false);
    expect(sameSet(['a', 'z'], points)).toBe(false);
  });

  it('draws the road in pieces of 20 stops ending at the school', () => {
    const order = Array.from({ length: 45 }, (_, i) => north(`p${i}`, 45 - i));
    const chunks = roadChunks(order, school);
    expect(chunks.map((c) => c.stops.length)).toEqual([20, 20, 5]);
    expect(chunks[1]!.from).toEqual(order[20]);
    expect(chunks[2]!.stops.at(-1)!.key).toBe('school');
  });

  it('costs about a fifth of a cent a press on a normal route', () => {
    expect(pressCostUsd(20)).toBeCloseTo(0.002);
    expect(pressCostUsd(48)).toBeCloseTo(0.0055);
  });
});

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

describe('route planner', () => {
  const off = () => new RoutePlanner(new ConfigService({}), {} as PrismaService);

  it('is off unless BUS_ROUTE_PLANNER is 1', async () => {
    const p = off();
    expect(p.available).toBe(false);
    await expect(p.optimize(school, [north('a', 1)])).resolves.toBeNull();
  });

  it('spaces presses out per route and caps a school per day', async () => {
    const clock = { now: Date.UTC(2026, 11, 28, 5, 0) };
    const p = off().withCounter(memoryCounter(clock));
    const at = () => new Date(clock.now);
    expect(await p.allow({ tenantId: 's', routeId: 'r1' }, at())).toBe('ok');
    clock.now += 1_000;
    expect(await p.allow({ tenantId: 's', routeId: 'r1' }, at())).toBe('too_soon');
    let ok = 1;
    for (let i = 0; i < MAX_DRAWS_PER_SCHOOL_DAY + 5; i++) {
      clock.now += MIN_DRAW_GAP_MS;
      if ((await p.allow({ tenantId: 's', routeId: 'r1' }, at())) === 'ok') ok++;
    }
    expect(ok).toBe(MAX_DRAWS_PER_SCHOOL_DAY);
  });

  it('asks nothing when the count cannot be read', async () => {
    const p = off().withCounter(() => Promise.reject(new Error('db down')));
    expect(await p.allow({ tenantId: 's', routeId: 'r1' })).toBe('too_many');
  });
});
