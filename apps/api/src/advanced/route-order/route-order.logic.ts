/**
 * "Draw best route" (owner, 27 Dec 2026): pure rules, no database. The office asks for the best
 * order of a route's shared stops and homes by driving time, may move a point up or down, and
 * saves it. Drivers follow the saved order in the morning and backwards in the afternoon.
 */
import {
  distanceMetres,
  planStops,
  type LatLng,
  type PlanStop,
} from '../home-location/home-location.logic';

/** A point the bus stops at: a shared stop (its id) or a child's home (`home:<studentId>`). */
export interface OrderPoint {
  key: string;
  lat: number;
  lng: number;
}

/** Most points one "Draw best route" can order (Amazon takes 50 waypoints; we keep a margin). */
export const MAX_ORDER_POINTS = 48;
/** Up to this many points Amazon prices the request as Advanced ($1.50 per 1,000), not Premium. */
export const ADVANCED_MAX_POINTS = 28;
/** One road request covers at most this many stops (Amazon takes 25 waypoints). */
export const ROAD_CHUNK = 20;

/** The key of a child's home on the route list (the same as the driver's list). */
export const homeKey = (studentId: string) => `home:${studentId}`;

export interface AppliedOrder {
  /** Every point, in morning pickup order. */
  keys: string[];
  /** Points that were not in the saved order (placed where they add the least distance). */
  added: string[];
  /** Saved points that are no longer on the route. */
  removed: string[];
}

/**
 * Today's points in the office's saved order (only keys are saved, never a copy of a home's
 * position, so a home deleted when a child leaves leaves nothing behind here). Points still on the route keep their place; a new
 * point goes where it adds the least straight-line distance (between two neighbours, before the
 * first, or after the last on the way to the school). The office is shown what changed.
 */
export function applySavedOrder(
  saved: string[],
  points: OrderPoint[],
  school: LatLng | null,
): AppliedOrder {
  const byKey = new Map(points.map((p) => [p.key, p]));
  const savedKeys = new Set(saved);
  const removed = saved.filter((k) => !byKey.has(k));
  const order: OrderPoint[] = saved.flatMap((k) => {
    const p = byKey.get(k);
    return p ? [p] : [];
  });
  const added: string[] = [];
  for (const p of points) {
    if (savedKeys.has(p.key)) continue;
    added.push(p.key);
    order.splice(cheapestSlot(order, p, school), 0, p);
  }
  return { keys: order.map((p) => p.key), added, removed };
}

/** Where `p` adds the least distance to `order` (which ends at `school`, when known). */
function cheapestSlot(order: OrderPoint[], p: LatLng, school: LatLng | null): number {
  if (order.length === 0) return 0;
  let best = 0;
  let bestCost = distanceMetres(p, order[0]!);
  for (let i = 1; i <= order.length; i++) {
    const a = order[i - 1]!;
    const b = i < order.length ? order[i]! : school;
    const cost = b
      ? distanceMetres(a, p) + distanceMetres(p, b) - distanceMetres(a, b)
      : distanceMetres(a, p);
    if (cost < bestCost) {
      best = i;
      bestCost = cost;
    }
  }
  return best;
}

/** A home on the route (a child with no shared stop and a confirmed home). */
export interface RouteHomePoint {
  studentId: string;
  lat: number;
  lng: number;
}

/**
 * The morning order of a route's list: the office's saved order when there is one, otherwise
 * the straight-line plan (shared stops in the office's order, each home after its nearest stop).
 * Shared stops not yet placed on the map come last, in the office's order. Answers keys.
 */
export function routeOrder(
  stops: PlanStop[],
  homes: RouteHomePoint[],
  saved: string[] | null,
  school: LatLng | null,
): string[] {
  if (!saved) {
    return planStops(stops, homes).map((e) => (e.kind === 'stop' ? e.id : homeKey(e.studentId)));
  }
  const placed: OrderPoint[] = [
    ...stops.flatMap((s) =>
      s.lat !== null && s.lng !== null ? [{ key: s.id, lat: s.lat, lng: s.lng }] : [],
    ),
    ...homes.map((h) => ({ key: homeKey(h.studentId), lat: h.lat, lng: h.lng })),
  ];
  const unplaced = [...stops]
    .filter((s) => s.lat === null || s.lng === null)
    .sort((a, b) => a.sequence - b.sequence)
    .map((s) => s.id);
  return [...applySavedOrder(saved, placed, school).keys, ...unplaced];
}

/**
 * Amazon orders the points from the school outward (the afternoon drop-off order, with no end
 * point). The morning pickup runs it backwards and ends at the school.
 */
export function morningFromOptimized(optimizedIds: string[], points: OrderPoint[]): string[] {
  const known = new Set(points.map((p) => p.key));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of optimizedIds) {
    if (known.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  // Anything Amazon left out (it should not) keeps its place at the far end.
  for (const p of points) if (!seen.has(p.key)) out.push(p.key);
  return out.reverse();
}

/** Whether `keys` is exactly the route's points, each once (a save of a stale list is refused). */
export function sameSet(keys: string[], points: OrderPoint[]): boolean {
  if (keys.length !== points.length || new Set(keys).size !== keys.length) return false;
  const known = new Set(points.map((p) => p.key));
  return keys.every((k) => known.has(k));
}

/**
 * The road requests for a morning order ending at the school: each takes a start and up to
 * {@link ROAD_CHUNK} stops, and the next starts where the last ended.
 */
export function roadChunks(
  order: OrderPoint[],
  school: LatLng,
): { from: LatLng; stops: OrderPoint[] }[] {
  const all: OrderPoint[] = [...order, { key: 'school', lat: school.lat, lng: school.lng }];
  if (all.length < 2) return [];
  const out: { from: LatLng; stops: OrderPoint[] }[] = [];
  for (let i = 1; i < all.length; i += ROAD_CHUNK) {
    out.push({ from: all[i - 1]!, stops: all.slice(i, i + ROAD_CHUNK) });
  }
  return out;
}

/** What one press costs in US dollars (Frankfurt prices, 27 Dec 2026), for the office's note. */
export function pressCostUsd(points: number): number {
  const optimize = points <= ADVANCED_MAX_POINTS ? 0.0015 : 0.004;
  const roads = Math.ceil(points / ROAD_CHUNK) * 0.0005;
  return optimize + roads;
}
