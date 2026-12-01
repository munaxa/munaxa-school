import {
  filterPoints,
  isExpired,
  MAX_TRIP_MS,
  servesRound,
  type IncomingPoint,
} from './bus-trip.logic';

const start = new Date('2026-12-01T06:00:00Z');
const at = (s: number) => new Date(start.getTime() + s * 1000);
const p = (s: number, lat = 31.95, lng = 35.91, extra: Partial<IncomingPoint> = {}) => ({
  lat,
  lng,
  recordedAt: at(s),
  ...extra,
});

describe('bus trip rules', () => {
  const now = at(600);

  it('keeps ordinary points in time order', () => {
    const kept = filterPoints(
      [p(20, 31.951), p(10, 31.9505)],
      { startedAt: start, last: null },
      now,
    );
    expect(kept.map((k) => k.recordedAt.getTime())).toEqual([at(10).getTime(), at(20).getTime()]);
  });

  it('drops points before the trip, in the future, or after the automatic stop', () => {
    const kept = filterPoints(
      [p(-3600), p(600 + 3600), p(30)],
      { startedAt: start, last: null },
      now,
    );
    expect(kept).toHaveLength(1);
    const late = new Date(start.getTime() + MAX_TRIP_MS + 120_000);
    expect(
      filterPoints([p(MAX_TRIP_MS / 1000 + 60)], { startedAt: start, last: null }, late),
    ).toHaveLength(0);
  });

  it('drops a jump no bus can drive (50 km in 10 seconds)', () => {
    const kept = filterPoints([p(10), p(20, 32.4)], { startedAt: start, last: null }, now);
    expect(kept).toHaveLength(1);
  });

  it('drops inaccurate, null-island and too-frequent points', () => {
    const kept = filterPoints(
      [p(10, 31.95, 35.91, { accuracy: 900 }), p(11, 0, 0), p(12), p(13)],
      { startedAt: start, last: null },
      now,
    );
    expect(kept).toHaveLength(1);
  });

  it('never goes back in time behind the last stored point', () => {
    const kept = filterPoints(
      [p(30)],
      { startedAt: start, last: { lat: 31.95, lng: 35.91, at: at(40) } },
      now,
    );
    expect(kept).toHaveLength(0);
  });

  it('expires a trip after three hours', () => {
    expect(isExpired(start, new Date(start.getTime() + MAX_TRIP_MS - 1))).toBe(false);
    expect(isExpired(start, new Date(start.getTime() + MAX_TRIP_MS))).toBe(true);
  });

  it('matches trip rounds', () => {
    expect(servesRound(1, 1, 1)).toBe(true);
    expect(servesRound(1, 2, null)).toBe(false);
    expect(servesRound(1, null, 2)).toBe(false);
    expect(servesRound(3, 2, 2)).toBe(true);
    expect(servesRound(null, 1, 2)).toBe(true);
  });
});
