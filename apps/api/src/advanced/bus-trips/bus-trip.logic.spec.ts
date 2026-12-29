import {
  canMark,
  eventKind,
  filterPoints,
  markEvent,
  minutesOf,
  reminderMinute,
  riderStatus,
  schoolClock,
  skipCovers,
  idleAnchor,
  IDLE_END_MS,
  isExpired,
  isIdle,
  MAX_TRIP_MS,
  MORNING_TRIP,
  servesRound,
  type IncomingPoint,
  nextDropOff,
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

describe('student list taps', () => {
  it('stores the morning and afternoon events', () => {
    expect(markEvent(0, 'on')).toBe('BOARD_AM');
    expect(markEvent(0, 'off')).toBe('ARRIVE_SCHOOL');
    expect(markEvent(0, 'not_here')).toBe('NOT_HERE_AM');
    expect(markEvent(1, 'on')).toBe('BOARD_PM');
    expect(markEvent(2, 'off')).toBe('ARRIVE_HOME');
    expect(markEvent(null, 'not_here')).toBe('NOT_HERE_PM');
    expect(eventKind('ARRIVE_HOME')).toBe('off');
  });

  it('reads where a child is: off beats on beats not here', () => {
    expect(riderStatus([])).toBe('waiting');
    expect(riderStatus([{ eventType: 'NOT_HERE_AM' }])).toBe('not_here');
    expect(riderStatus([{ eventType: 'NOT_HERE_AM' }, { eventType: 'BOARD_AM' }])).toBe('on');
    expect(riderStatus([{ eventType: 'BOARD_PM' }, { eventType: 'ARRIVE_HOME' }])).toBe('off');
  });

  it('allows only the next sensible tap', () => {
    expect(canMark('waiting', 'on')).toBe(true);
    expect(canMark('not_here', 'on')).toBe(true);
    expect(canMark('waiting', 'off')).toBe(false);
    expect(canMark('on', 'off')).toBe(true);
    expect(canMark('on', 'not_here')).toBe(false);
    expect(canMark('off', 'on')).toBe(false);
  });

  it('a not-riding day covers the trips the parent picked', () => {
    expect(skipCovers(null, 0)).toBe(false);
    expect(skipCovers({ morning: true, afternoon: false }, 0)).toBe(true);
    expect(skipCovers({ morning: true, afternoon: false }, 1)).toBe(false);
    expect(skipCovers({ morning: false, afternoon: true }, 2)).toBe(true);
  });
});

describe('not-riding reminder time', () => {
  const base = {
    morning: false,
    afternoon: false,
    stopTime: null,
    morningTime: null,
    round1Time: null,
    round2Time: null,
    studentRound: null,
  };

  it('30 minutes before the child is picked up in the morning', () => {
    expect(
      reminderMinute({ ...base, morning: true, stopTime: '07:05', morningTime: '06:45' }),
    ).toBe(6 * 60 + 35);
    expect(reminderMinute({ ...base, morning: true, morningTime: '06:45' })).toBe(6 * 60 + 15);
    expect(reminderMinute({ ...base, morning: true })).toBe(6 * 60 + 30);
  });

  it('before the afternoon trip the child rides', () => {
    const pm = { ...base, afternoon: true, round1Time: '13:30', round2Time: '14:45' };
    expect(reminderMinute(pm)).toBe(13 * 60);
    expect(reminderMinute({ ...pm, studentRound: 2 })).toBe(14 * 60 + 15);
    expect(reminderMinute({ ...base, afternoon: true })).toBe(12 * 60);
    expect(minutesOf('7:5')).toBeNull();
  });

  it('reads the school clock in its own time zone', () => {
    const now = new Date('2026-12-26T22:30:00Z');
    expect(schoolClock('Asia/Amman', now)).toEqual({ day: '2026-12-27', minute: 90 });
    expect(schoolClock('Not/AZone', now).day).toBe('2026-12-26');
  });
});

describe('the next drop-off (afternoon)', () => {
  const r = (
    studentId: string,
    status: 'waiting' | 'on' | 'off' | 'not_here',
    stop: { id: string; sequence: number } | null,
    notRiding = false,
  ) => ({ studentId, status, stop, notRiding });
  const a = { id: 'stop-a', sequence: 1 };
  const b = { id: 'home:b', sequence: 2 };
  const c = { id: 'stop-c', sequence: 3 };

  it('waits until every child who rides got on (or is not here) at school', () => {
    expect(nextDropOff([r('1', 'on', a), r('2', 'waiting', c)], 1)).toEqual([]);
    expect(nextDropOff([r('1', 'on', a), r('2', 'waiting', c, true)], 1)).toEqual(['1']);
    expect(nextDropOff([r('1', 'on', a), r('2', 'not_here', c)], 1)).toEqual(['1']);
  });

  it('is the stop last in the morning order, every child still on there', () => {
    const riders = [r('1', 'on', a), r('2', 'on', c), r('3', 'on', c), r('4', 'on', b)];
    expect(nextDropOff(riders, 2)).toEqual(['2', '3']);
    const after = [r('1', 'on', a), r('2', 'off', c), r('3', 'off', c), r('4', 'on', b)];
    expect(nextDropOff(after, 2)).toEqual(['4']);
  });

  it('never on the morning trip, never a child with no stop, nothing once all are off', () => {
    expect(nextDropOff([r('1', 'on', a)], MORNING_TRIP)).toEqual([]);
    expect(nextDropOff([r('1', 'on', a)], null)).toEqual([]);
    expect(nextDropOff([r('1', 'on', null)], 1)).toEqual([]);
    expect(nextDropOff([r('1', 'off', a)], 1)).toEqual([]);
  });
});
