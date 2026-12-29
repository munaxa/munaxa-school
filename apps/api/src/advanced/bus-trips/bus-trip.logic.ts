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
  | 'BOARD_AM'
  | 'ARRIVE_SCHOOL'
  | 'BOARD_PM'
  | 'ARRIVE_HOME'
  | 'NOT_HERE_AM'
  | 'NOT_HERE_PM';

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

// --- The road ahead for a family (owner, 29 Dec 2026) -----------------------------------------

/** The Driver app's last road path is kept on the open trip; older than this, it is not shown. */
export const ROAD_AHEAD_MAX_AGE_MS = 15 * 60 * 1000;
/** Further than this from the kept path, the bus took another road: show no line until a new one. */
export const ROAD_AHEAD_OFF_PATH_M = 300;
/** At most this many points go to a phone (the line is thinned evenly past it). */
export const ROAD_AHEAD_MAX_POINTS = 400;

/** One leg of the kept path: to a stop key (a shared stop's id or `home:<studentId>`). */
export interface KeptLeg {
  to: string;
  /** [lng, lat] pairs along the road. */
  path: [number, number][];
}

/**
 * The road from the bus to this family's own stop, as one line of [lng, lat] pairs, or null.
 *
 * Privacy: the kept path runs through other children's stops. A family gets only the part from
 * where the bus is now to their own stop: one plain line with no stop marks or leg breaks, never
 * the road past their stop, and nothing once their stop is behind the bus.
 */
export function roadAhead(input: {
  legs: readonly KeptLeg[] | null;
  keptAt: Date | null;
  stopKey: string | null;
  bus: { lat: number; lng: number } | null;
  now: Date;
}): [number, number][] | null {
  const { legs, keptAt, stopKey, bus, now } = input;
  if (!legs || !keptAt || !stopKey || !bus) return null;
  if (now.getTime() - keptAt.getTime() > ROAD_AHEAD_MAX_AGE_MS) return null;
  const end = legs.findIndex((l) => l.to === stopKey);
  if (end < 0) return null;
  const line: [number, number][] = [];
  for (const leg of legs.slice(0, end + 1)) {
    for (const p of leg.path) {
      const last = line[line.length - 1];
      if (!last || last[0] !== p[0] || last[1] !== p[1]) line.push(p);
    }
  }
  if (line.length < 2) return null;
  // Start the line where the bus is: the closest point of the path.
  // Where a road is driven twice (into a dead end and back), the earlier pass wins.
  const gaps = line.map((p) => distanceMetres(bus.lat, bus.lng, p[1], p[0]));
  const best = Math.min(...gaps);
  if (best > ROAD_AHEAD_OFF_PATH_M) return null;
  const from = gaps.findIndex((d) => d <= best + 40);
  const ahead: [number, number][] = [[bus.lng, bus.lat], ...line.slice(from + 1)];
  if (ahead.length < 2) return null;
  if (ahead.length <= ROAD_AHEAD_MAX_POINTS) return ahead;
  const step = (ahead.length - 1) / (ROAD_AHEAD_MAX_POINTS - 1);
  return Array.from({ length: ROAD_AHEAD_MAX_POINTS }, (_, i) => ahead[Math.round(i * step)]!);
}

/** Reads the kept path from the database's JSON, dropping anything malformed. */
export function keptLegs(value: unknown): KeptLeg[] | null {
  if (!Array.isArray(value)) return null;
  const legs: KeptLeg[] = [];
  for (const leg of value) {
    if (!leg || typeof leg !== 'object') return null;
    const { to, path } = leg as { to?: unknown; path?: unknown };
    if (typeof to !== 'string' || !Array.isArray(path)) return null;
    legs.push({
      to,
      path: path.filter(
        (p): p is [number, number] =>
          Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number',
      ),
    });
  }
  return legs;
}
