/**
 * Pure rules for live bus trips (docs/security/bus-tracking.md). No database access here, so every
 * rule is unit-tested on its own (bus-trip.logic.spec.ts).
 */

/** A trip nobody ended stops sharing by itself after this long. */
export const MAX_TRIP_MS = 3 * 60 * 60 * 1000;
/** Stored trip points are deleted after this many days. */
export const POINT_RETENTION_DAYS = 30;
/** At most this many points in one upload (a phone that was offline sends what it kept). */
export const MAX_POINTS_PER_UPLOAD = 120;
/** Points closer together than this are not stored (the phone sends one every ~10 seconds). */
export const MIN_POINT_GAP_MS = 3_000;
/** A point further from the previous one than a bus could drive is dropped (km/h). */
export const MAX_PLAUSIBLE_SPEED_KMH = 150;
/** A point with a worse accuracy than this (metres) is dropped. */
export const MAX_ACCURACY_M = 200;
/** A phone clock may run this far ahead of the server before its points are dropped. */
export const CLOCK_SKEW_MS = 60_000;
/** A trip whose bus has not moved this far... */
export const IDLE_RADIUS_M = 250;
/** ...for this long (or sent nothing for this long) ends by itself: a forgotten End trip. */
export const IDLE_END_MS = 20 * 60 * 1000;

/**
 * The idle anchor after `points` (oldest first): the anchor, and its time, move when a point is
 * more than IDLE_RADIUS_M from it. The trip's first position counts as held since `startedAt`,
 * so a phone that starts reporting late cannot reset the clock by itself.
 */
export function idleAnchor(
  anchor: { lat: number; lng: number; at: Date } | null,
  points: readonly { lat: number; lng: number; recordedAt: Date }[],
  startedAt: Date,
): { lat: number; lng: number; at: Date } | null {
  let current = anchor;
  for (const p of points) {
    if (!current) {
      current = { lat: p.lat, lng: p.lng, at: startedAt };
    } else if (distanceMetres(current.lat, current.lng, p.lat, p.lng) > IDLE_RADIUS_M) {
      current = { lat: p.lat, lng: p.lng, at: p.recordedAt };
    }
  }
  return current;
}

/** Idle too long at `now`: counted from the last move, or from the start when it never moved. */
export function isIdle(movedAt: Date | null, startedAt: Date, now: Date): boolean {
  return now.getTime() - (movedAt ?? startedAt).getTime() >= IDLE_END_MS;
}

/** Parents see a live position only if it is fresher than this; older shows as "waiting". */
export const LIVE_FRESH_MS = 2 * 60 * 1000;

export interface IncomingPoint {
  lat: number;
  lng: number;
  recordedAt: Date;
  accuracy?: number | null;
  speed?: number | null;
  heading?: number | null;
}

export interface LastPoint {
  lat: number;
  lng: number;
  at: Date;
}

/** Whether a trip that is still open has run past the automatic stop. */
export function isExpired(startedAt: Date, now: Date): boolean {
  return now.getTime() - startedAt.getTime() >= MAX_TRIP_MS;
}

/** Great-circle distance in metres. */
export function distanceMetres(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Keep only the points worth storing, in time order: inside the trip's time window, accurate
 * enough, at least MIN_POINT_GAP_MS apart, and reachable from the previous kept point at a
 * plausible speed. Returns the kept points; everything else is dropped silently (the phone is not
 * told which, so a bad clock or GPS glitch cannot be probed).
 */
export function filterPoints(
  points: readonly IncomingPoint[],
  trip: { startedAt: Date; last: LastPoint | null },
  now: Date,
): IncomingPoint[] {
  const earliest = trip.startedAt.getTime() - CLOCK_SKEW_MS;
  const latest = Math.min(now.getTime() + CLOCK_SKEW_MS, trip.startedAt.getTime() + MAX_TRIP_MS);
  const sorted = [...points]
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
    .filter((p) => Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180)
    .filter((p) => !(p.lat === 0 && p.lng === 0))
    .filter((p) => {
      const t = p.recordedAt.getTime();
      return Number.isFinite(t) && t >= earliest && t <= latest;
    })
    .filter((p) => p.accuracy == null || (p.accuracy >= 0 && p.accuracy <= MAX_ACCURACY_M))
    .sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());

  const kept: IncomingPoint[] = [];
  let prev: LastPoint | null = trip.last;
  for (const p of sorted) {
    if (prev) {
      const gap = p.recordedAt.getTime() - prev.at.getTime();
      if (gap < MIN_POINT_GAP_MS) continue; // too close, or older than what we already have
      const kmh = distanceMetres(prev.lat, prev.lng, p.lat, p.lng) / 1000 / (gap / 3_600_000);
      if (kmh > MAX_PLAUSIBLE_SPEED_KMH) continue;
    }
    kept.push(p);
    prev = { lat: p.lat, lng: p.lng, at: p.recordedAt };
  }
  return kept;
}

/** `tripRound` of a morning trip. 1 and 2 are the afternoon 1st and 2nd trips. */
export const MORNING_TRIP = 0;

/**
 * Whether a bus serving `busRound` on a trip of `tripRound` carries a student who rides
 * `studentRound`. Bus and student rounds are afternoon trips: 1 (1st), 2 (2nd), 3 or null (both /
 * not set). The morning trip carries every student the bus carries, whatever their afternoon trip.
 */
export function servesRound(
  studentRound: number | null,
  busRound: number | null,
  tripRound: number | null,
): boolean {
  const rides = (round: number | null) =>
    studentRound === null || studentRound === 3 || round === null || round === studentRound;
  return rides(busRound) && (tripRound === MORNING_TRIP || rides(tripRound));
}

// --- The bus student list -----------------------------------------------------------------------

/** What the driver (or bus assistant) taps for one child. */
export type MarkKind = 'on' | 'off' | 'not_here';

/**
 * How long after a trip ends its taps are still taken: a phone that lost signal sends them when
 * it comes back (the time stays inside the trip).
 */
export const LATE_MARK_MS = 2 * 60 * 60 * 1000;
export const MARK_KINDS: readonly MarkKind[] = ['on', 'off', 'not_here'];

export type BusEvent =
  'BOARD_AM' | 'ARRIVE_SCHOOL' | 'BOARD_PM' | 'ARRIVE_HOME' | 'NOT_HERE_AM' | 'NOT_HERE_PM';

/** The stored event for a tap on a trip: the morning trip ends at school, afternoon trips at home. */
export function markEvent(tripRound: number | null, kind: MarkKind): BusEvent {
  const morning = tripRound === MORNING_TRIP;
  if (kind === 'on') return morning ? 'BOARD_AM' : 'BOARD_PM';
  if (kind === 'off') return morning ? 'ARRIVE_SCHOOL' : 'ARRIVE_HOME';
  return morning ? 'NOT_HERE_AM' : 'NOT_HERE_PM';
}

/** The tap an event stands for (whichever trip it was on). */
export function eventKind(event: BusEvent): MarkKind {
  if (event === 'BOARD_AM' || event === 'BOARD_PM') return 'on';
  if (event === 'ARRIVE_SCHOOL' || event === 'ARRIVE_HOME') return 'off';
  return 'not_here';
}

export type RiderStatus = 'waiting' | 'on' | 'off' | 'not_here';

/**
 * A child's place on a trip from that trip's events: got off beats got on, and either beats not
 * here (a child marked not here who then gets on is on the bus).
 */
export function riderStatus(events: readonly { eventType: BusEvent }[]): RiderStatus {
  const kinds = new Set(events.map((e) => eventKind(e.eventType)));
  if (kinds.has('off')) return 'off';
  if (kinds.has('on')) return 'on';
  if (kinds.has('not_here')) return 'not_here';
  return 'waiting';
}

/** Whether a tap is allowed next: got off only for a child on the bus. */
export function canMark(status: RiderStatus, kind: MarkKind): boolean {
  if (kind === 'off') return status === 'on';
  if (kind === 'on') return status === 'waiting' || status === 'not_here';
  return status === 'waiting';
}

/** Whether a not-riding day covers a trip. */
export function skipCovers(
  skip: { morning: boolean; afternoon: boolean } | null | undefined,
  tripRound: number | null,
): boolean {
  if (!skip) return false;
  return tripRound === MORNING_TRIP ? skip.morning : skip.afternoon;
}

/** How long before the bus reaches the child's stop the parent is reminded. */
export const SKIP_REMINDER_LEAD_MIN = 30;
/** When no trip time is set: remind at these school times. */
const FALLBACK_MORNING = '06:30';
const FALLBACK_AFTERNOON = '12:00';

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Minutes after midnight of an "HH:MM" time, or null. */
export function minutesOf(hhmm: string | null | undefined): number | null {
  const m = hhmm ? HHMM.exec(hhmm) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/**
 * The school time (minutes after midnight) to remind a parent of a not-riding day: the earliest
 * trip it covers, SKIP_REMINDER_LEAD_MIN before the bus. Morning: the child's stop time, else the
 * route's morning time. Afternoon: the child's afternoon trip time (2nd trip only if they ride
 * only the 2nd).
 */
export function reminderMinute(input: {
  morning: boolean;
  afternoon: boolean;
  stopTime: string | null;
  morningTime: string | null;
  round1Time: string | null;
  round2Time: string | null;
  studentRound: number | null;
}): number {
  if (input.morning) {
    const t = minutesOf(input.stopTime) ?? minutesOf(input.morningTime);
    return Math.max(
      0,
      (t ?? minutesOf(FALLBACK_MORNING)! + SKIP_REMINDER_LEAD_MIN) - SKIP_REMINDER_LEAD_MIN,
    );
  }
  const t =
    input.studentRound === 2
      ? (minutesOf(input.round2Time) ?? minutesOf(input.round1Time))
      : (minutesOf(input.round1Time) ?? minutesOf(input.round2Time));
  return Math.max(
    0,
    (t ?? minutesOf(FALLBACK_AFTERNOON)! + SKIP_REMINDER_LEAD_MIN) - SKIP_REMINDER_LEAD_MIN,
  );
}

/** The school's calendar day (YYYY-MM-DD) and minute of the day at `now`. */
export function schoolClock(timeZone: string, now: Date): { day: string; minute: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
    return {
      day: `${get('year')}-${get('month')}-${get('day')}`,
      minute: Number(get('hour')) * 60 + Number(get('minute')),
    };
  } catch {
    return {
      day: now.toISOString().slice(0, 10),
      minute: now.getUTCHours() * 60 + now.getUTCMinutes(),
    };
  }
}

/**
 * The children at the bus's next drop-off on an afternoon trip (owner, 29 Dec 2026: "when my
 * child turns to drop off, tell me so I can watch the map and meet the bus"). Nothing while any
 * child who rides is still to get on at school, and nothing on the morning trip. The order is the
 * Driver app's: the route's morning order backwards, children with no stop never next.
 */
export function nextDropOff(
  riders: readonly {
    studentId: string;
    status: RiderStatus;
    notRiding: boolean;
    stop: { id: string; sequence: number } | null;
  }[],
  tripRound: number | null,
): string[] {
  if (tripRound === null || tripRound === MORNING_TRIP) return [];
  const riding = riders.filter((r) => !r.notRiding);
  if (riding.some((r) => r.status === 'waiting')) return [];
  let next: { id: string; sequence: number } | null = null;
  for (const r of riding) {
    if (r.status !== 'on' || !r.stop) continue;
    if (!next || r.stop.sequence > next.sequence) next = r.stop;
  }
  if (!next) return [];
  const key = next.id;
  return riding.filter((r) => r.status === 'on' && r.stop?.id === key).map((r) => r.studentId);
}
