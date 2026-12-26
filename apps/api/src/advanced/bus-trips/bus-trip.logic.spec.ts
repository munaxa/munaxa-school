import {
  filterPoints,
  idleAnchor,
  IDLE_END_MS,
  isExpired,
  isIdle,
  MAX_TRIP_MS,
  MORNING_TRIP,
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

  it('ends a trip whose bus stood still for 20 minutes, not one that keeps driving', () => {
    // Parked at school: points within 250 m never move the anchor.
    const parked = idleAnchor(null, [p(60), p(600, 31.9505), p(1300, 31.951)], start);
    expect(parked?.at).toEqual(start);
    expect(isIdle(parked?.at ?? null, start, at(1200))).toBe(true);
    // Driving: every point is more than 250 m from the last anchor.
    const driving = idleAnchor(null, [p(0), p(600, 31.96), p(1200, 31.97)], start);
    expect(driving?.at).toEqual(at(1200));
    expect(isIdle(driving?.at ?? null, start, at(1300))).toBe(false);
    // A phone that never reported counts from the start.
    expect(isIdle(null, start, new Date(start.getTime() + IDLE_END_MS))).toBe(true);
    expect(isIdle(null, start, new Date(start.getTime() + IDLE_END_MS - 1))).toBe(false);
  });

  it('matches trip rounds', () => {
    expect(servesRound(1, 1, 1)).toBe(true);
    expect(servesRound(1, 2, null)).toBe(false);
    expect(servesRound(1, null, 2)).toBe(false);
    expect(servesRound(3, 2, 2)).toBe(true);
    expect(servesRound(null, 1, 2)).toBe(true);
  });

  it('carries every student of the bus on the morning trip', () => {
    // A student on the afternoon 2nd trip still rides the morning trip of a bus serving both.
    expect(servesRound(2, null, MORNING_TRIP)).toBe(true);
    expect(servesRound(1, 1, MORNING_TRIP)).toBe(true);
    // But never another bus: a bus kept for the afternoon 1st trip is not a 2nd-trip child's bus.
    expect(servesRound(2, 1, MORNING_TRIP)).toBe(false);
  });
});
