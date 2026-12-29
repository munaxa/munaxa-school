/**
 * Student home locations (owner, 27 Dec 2026). Pure rules, no database: how far a parent may move
 * the home, and the order the bus visits shared stops and homes in.
 */

/** A parent may send or move the home at most this far from the point the office saved. */
export const MAX_PARENT_MOVE_M = 2000;

export interface LatLng {
  lat: number;
  lng: number;
}

/** Straight-line distance in metres (haversine). */
export function distanceMetres(a: LatLng, b: LatLng): number {
  const r = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Closer than this to the approved place, a parent's point takes their waiting change back. */
export const SAME_PLACE_M = 5;

export type ParentMove =
  /** Saved as a change waiting for the school (owner, 29 Dec 2026: every parent change waits). */
  | { kind: 'pending' }
  /** Back on the place the school approved: the waiting change is taken back. */
  | { kind: 'withdraw' }
  /** Further than 2 km from the office's point: refused. */
  | { kind: 'too_far'; metres: number };

/**
 * What happens to a parent's new home point, given the office's point (the anchor, 2 km limit)
 * and the place drivers use now (`approved`, null while nothing is approved).
 */
export function parentMove(
  anchor: LatLng | null,
  approved: LatLng | null,
  next: LatLng,
): ParentMove {
  if (anchor) {
    const metres = distanceMetres(anchor, next);
    if (metres > MAX_PARENT_MOVE_M) return { kind: 'too_far', metres };
  }
  if (approved && distanceMetres(approved, next) < SAME_PLACE_M) return { kind: 'withdraw' };
  return { kind: 'pending' };
}

/** A shared stop on a route, in the office's order. */
export interface PlanStop {
  id: string;
  sequence: number;
  lat: number | null;
  lng: number | null;
}

/** A child picked up at home (no shared stop). */
export interface PlanHome {
  studentId: string;
  lat: number;
  lng: number;
}

export type PlanEntry =
  { kind: 'stop'; id: string; order: number } | { kind: 'home'; studentId: string; order: number };

/** Nearest-neighbour order of points, starting from `from` (or the one furthest from the rest). */
function chain<T extends LatLng>(points: T[], from: LatLng | null): T[] {
  if (points.length <= 1) return [...points];
  const left = [...points];
  let at: LatLng;
  if (from) {
    at = from;
  } else {
    // No starting point: begin at the home furthest from the middle (the far end of the area),
    // so the bus sweeps toward the others instead of zig-zagging.
    const mid = {
      lat: left.reduce((s, p) => s + p.lat, 0) / left.length,
      lng: left.reduce((s, p) => s + p.lng, 0) / left.length,
    };
    let far = 0;
    left.forEach((p, i) => {
      if (distanceMetres(p, mid) > distanceMetres(left[far]!, mid)) far = i;
    });
    at = left[far]!;
  }
  const out: T[] = [];
  while (left.length > 0) {
    let best = 0;
    left.forEach((p, i) => {
      if (distanceMetres(at, p) < distanceMetres(at, left[best]!)) best = i;
    });
    const [next] = left.splice(best, 1);
    out.push(next!);
    at = next!;
  }
  return out;
}

/**
 * The morning pickup order of a route: the office's shared stops in their order, with each child
 * picked up at home placed right after the shared stop nearest to the home. With no placed shared
 * stop, the homes come in a nearest-neighbour chain. `order` counts from 1. The afternoon runs the
 * same list backwards (the apps reverse it).
 */
export function planStops(stops: PlanStop[], homes: PlanHome[]): PlanEntry[] {
  const ordered = [...stops].sort((a, b) => a.sequence - b.sequence);
  const placed = ordered.filter((s): s is PlanStop & LatLng => s.lat !== null && s.lng !== null);
  const after = new Map<string, PlanHome[]>();
  const loose: PlanHome[] = [];
  for (const h of homes) {
    if (placed.length === 0) {
      loose.push(h);
      continue;
    }
    let near = placed[0]!;
    for (const s of placed) if (distanceMetres(h, s) < distanceMetres(h, near)) near = s;
    const list = after.get(near.id) ?? [];
    list.push(h);
    after.set(near.id, list);
  }
  const out: PlanEntry[] = [];
  const push = (e: { kind: 'stop'; id: string } | { kind: 'home'; studentId: string }) =>
    out.push({ ...e, order: out.length + 1 });
  for (const s of ordered) {
    push({ kind: 'stop', id: s.id });
    const group = after.get(s.id);
    if (group && s.lat !== null && s.lng !== null) {
      for (const h of chain(group, { lat: s.lat, lng: s.lng })) {
        push({ kind: 'home', studentId: h.studentId });
      }
    }
  }
  for (const h of chain(loose, null)) push({ kind: 'home', studentId: h.studentId });
  return out;
}
