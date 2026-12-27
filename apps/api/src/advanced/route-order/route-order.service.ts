import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { requireTenantId } from '../../common/tenant.util';
import { BusDirections } from '../bus-trips/bus-directions';
import type { LatLng } from '../home-location/home-location.logic';
import { RoutePlanner } from './route-planner';
import { RouteOrderRepository, type RouteOrderData } from './route-order.repository';
import {
  MAX_ORDER_POINTS,
  applySavedOrder,
  homeKey,
  morningFromOptimized,
  roadChunks,
  routeOrder,
  sameSet,
  type OrderPoint,
} from './route-order.logic';

/** One stop or home on the office's list. Homes carry the child's name (office roles only). */
interface OrderEntry {
  key: string;
  kind: 'stop' | 'home';
  name: string;
  nameAr: string;
  lat: number | null;
  lng: number | null;
}

function placedPoints(d: RouteOrderData): OrderPoint[] {
  return [
    ...d.stops.flatMap((s) =>
      s.lat !== null && s.lng !== null ? [{ key: s.id, lat: s.lat, lng: s.lng }] : [],
    ),
    ...d.homes.map((h) => ({ key: homeKey(h.studentId), lat: h.lat, lng: h.lng })),
  ];
}

function entries(d: RouteOrderData, keys: string[]): OrderEntry[] {
  const stops = new Map(d.stops.map((s) => [s.id, s]));
  const homes = new Map(d.homes.map((h) => [homeKey(h.studentId), h]));
  return keys.flatMap((key): OrderEntry[] => {
    const s = stops.get(key);
    if (s) return [{ key, kind: 'stop', name: s.name, nameAr: s.name, lat: s.lat, lng: s.lng }];
    const h = homes.get(key);
    if (h) {
      return [
        {
          key,
          kind: 'home',
          name: `${h.firstNameEn} ${h.lastNameEn}`.trim(),
          nameAr: `${h.firstNameAr} ${h.lastNameAr}`.trim(),
          lat: h.lat,
          lng: h.lng,
        },
      ];
    }
    return [];
  });
}

/** A drawn order older than this no longer gives its totals to a save. */
const DRAFT_TTL_MS = 24 * 3_600_000;

@Injectable()
export class RouteOrderService {
  constructor(
    private readonly repo: RouteOrderRepository,
    private readonly planner: RoutePlanner,
    private readonly directions: BusDirections,
  ) {}

  private async load(routeId: string): Promise<RouteOrderData> {
    const d = await this.repo.data(routeId);
    if (!d) throw new NotFoundException('Route not found');
    return d;
  }

  async setSchool(lat: number, lng: number) {
    if (!(await this.repo.setSchool(lat, lng))) {
      throw new BadRequestException('Add the school campus first (Settings), then mark it.');
    }
    return { school: { lat, lng } };
  }

  /** The order drivers get now, and what changed since the office saved it. */
  async get(routeId: string) {
    const [d, school] = await Promise.all([this.load(routeId), this.repo.school()]);
    const saved = d.order?.points ?? null;
    const keys = routeOrder(d.stops, d.homes, saved, school);
    const points = placedPoints(d);
    let changes: { added: OrderEntry[]; removed: number; moved: OrderEntry[] } | null = null;
    if (saved && d.order?.savedAt) {
      const applied = applySavedOrder(saved, points, school);
      const savedAt = d.order.savedAt;
      // Homes and shared stops changed since the save (security review L-1: stops too).
      const movedKeys = [
        ...d.stops
          .filter((st) => saved.includes(st.id) && st.updatedAt > savedAt)
          .map((st) => st.id),
        ...d.homes
          .filter((h) => saved.includes(homeKey(h.studentId)) && h.updatedAt > savedAt)
          .map((h) => homeKey(h.studentId)),
      ];
      changes = {
        added: entries(d, applied.added),
        removed: applied.removed.length,
        moved: entries(d, movedKeys),
      };
    }
    const unchanged =
      changes !== null &&
      changes.added.length === 0 &&
      changes.removed === 0 &&
      changes.moved.length === 0;
    return {
      school,
      planner: this.planner.available,
      maxPoints: MAX_ORDER_POINTS,
      entries: entries(d, keys),
      saved:
        saved && d.order?.savedAt
          ? {
              savedAt: d.order.savedAt,
              distanceMetres: unchanged ? d.order.distanceMetres : null,
              durationSeconds: unchanged ? d.order.durationSeconds : null,
              changes,
            }
          : null,
    };
  }

  /**
   * Asks Amazon for the best order by driving time (from the school, backwards for the morning)
   * and draws the road. Nothing is saved: the office looks, may move points, then saves.
   */
  async draw(routeId: string) {
    if (!this.planner.available) {
      throw new ServiceUnavailableException('Drawing the best route is not switched on yet.');
    }
    const [d, school] = await Promise.all([this.load(routeId), this.repo.school()]);
    if (!school) throw new BadRequestException('Mark the school on the map first.');
    const points = placedPoints(d);
    if (points.length < 2) {
      throw new BadRequestException('The route needs at least two stops or homes on the map.');
    }
    if (points.length > MAX_ORDER_POINTS) {
      throw new BadRequestException(
        `This route has ${points.length} stops and homes. The best route works up to ${MAX_ORDER_POINTS}: use shared stops for children who live close together.`,
      );
    }
    const allowed = await this.planner.allow({ tenantId: requireTenantId(), routeId });
    if (allowed !== 'ok') {
      throw new HttpException(
        allowed === 'too_soon'
          ? 'Please wait a few seconds before drawing this route again.'
          : 'This school has drawn routes many times today. Try again tomorrow.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const best = await this.planner.optimize(school, points);
    if (!best)
      throw new ServiceUnavailableException('The route service did not answer. Try again.');
    const keys = morningFromOptimized(best.ids, points);
    // The totals of the morning road to the school when it can be drawn; otherwise Amazon's own
    // (from the school outward, without the way back).
    const road = await this.roadWithTotals(keys, points, school);
    const distanceMetres = road?.distanceMetres ?? best.distanceMetres;
    const durationSeconds = road?.durationSeconds ?? best.durationSeconds;
    const path = road?.path ?? null;
    // Only the order and totals are kept until the office saves (security review M-1: a road line
    // ends at each home, so it is answered to the office now and never stored).
    await this.repo.saveDraft(routeId, { keys, distanceMetres, durationSeconds });
    const unplaced = d.stops.filter((s) => s.lat === null || s.lng === null).map((s) => s.id);
    return {
      entries: entries(d, [...keys, ...unplaced]),
      distanceMetres: Math.round(distanceMetres),
      durationSeconds: Math.round(durationSeconds),
      path,
      unreachable: entries(d, best.unreachable),
    };
  }

  /**
   * Saves the office's order. The order just drawn keeps its road and totals; one the office
   * changed gets its road drawn again when the road service is on (it counts as a press).
   */
  async save(routeId: string, keys: string[]) {
    const [d, school] = await Promise.all([this.load(routeId), this.repo.school()]);
    const points = placedPoints(d);
    const stopIds = new Set(d.stops.map((s) => s.id));
    const placedKeys = keys.filter((k) => !stopIds.has(k) || points.some((p) => p.key === k));
    if (!sameSet(placedKeys, points)) {
      throw new ConflictException('The route changed while you were looking. Draw it again.');
    }
    const draft = d.order?.draftPoints;
    const fresh =
      d.order?.draftAt !== null &&
      d.order?.draftAt !== undefined &&
      Date.now() - d.order.draftAt.getTime() < DRAFT_TTL_MS;
    const asDrawn =
      fresh && draft !== null && draft !== undefined && draft.join(',') === placedKeys.join(',');
    let distanceMetres = asDrawn ? (d.order?.draftDistance ?? null) : null;
    let durationSeconds = asDrawn ? (d.order?.draftDuration ?? null) : null;
    if (!asDrawn && school && this.directions.available) {
      const allowed = await this.planner.allow({ tenantId: requireTenantId(), routeId });
      if (allowed === 'ok') {
        const road = await this.roadWithTotals(placedKeys, points, school);
        if (road) ({ distanceMetres, durationSeconds } = road);
      }
    }
    await this.repo.save(routeId, { keys: placedKeys, distanceMetres, durationSeconds });
    return this.get(routeId);
  }

  /** Back to the straight-line order. */
  async clear(routeId: string) {
    await this.load(routeId);
    await this.repo.clear(routeId);
    return this.get(routeId);
  }

  /** The road through the points in order, ending at the school (null when it can't be drawn). */
  private async roadWithTotals(keys: string[], points: OrderPoint[], school: LatLng) {
    if (!this.directions.available) return null;
    const byKey = new Map(points.map((p) => [p.key, p]));
    const order = keys.flatMap((k) => (byKey.has(k) ? [byKey.get(k)!] : []));
    const path: [number, number][] = [];
    let distanceMetres = 0;
    let durationSeconds = 0;
    for (const chunk of roadChunks(order, school)) {
      const r = await this.directions.route(chunk.from, chunk.stops);
      if (!r) return null;
      distanceMetres += r.distanceMetres;
      durationSeconds += r.durationSeconds;
      for (const leg of r.legs) path.push(...leg.path);
    }
    return { path, distanceMetres, durationSeconds };
  }
}
