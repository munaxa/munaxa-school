import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GeoRoutesClient, OptimizeWaypointsCommand } from '@aws-sdk/client-geo-routes';
import { PrismaService } from '../../prisma/prisma.service';
import { BusDirections, type RouteCounter } from '../bus-trips/bus-directions';
import type { LatLng } from '../home-location/home-location.logic';
import { MAX_ORDER_POINTS, type OrderPoint } from './route-order.logic';

/** At most one "Draw best route" per route in this long. */
export const MIN_DRAW_GAP_MS = 10_000;
/** At most this many per school per day (worst case about $0.55 a day). */
export const MAX_DRAWS_PER_SCHOOL_DAY = 100;

export interface OptimizedOrder {
  /** Point keys from the school outward (the afternoon order). */
  ids: string[];
  distanceMetres: number;
  durationSeconds: number;
  /** Points Amazon could not reach by road (left out of `ids`). */
  unreachable: string[];
}

/**
 * The best order of a route's stops by driving time, from Amazon Location Service (Optimize
 * Waypoints) in the same region as everything else. It receives only points, never a name.
 * Off unless BUS_ROUTE_PLANNER=1 (the API's role then holds geo-routes:OptimizeWaypoints).
 */
@Injectable()
export class RoutePlanner {
  private readonly logger = new Logger(RoutePlanner.name);
  private readonly client: GeoRoutesClient | null;
  private count: RouteCounter;

  constructor(config: ConfigService, prisma: PrismaService) {
    this.client =
      config.get<string>('BUS_ROUTE_PLANNER') === '1'
        ? new GeoRoutesClient({ region: config.get<string>('AWS_REGION') ?? 'eu-central-1' })
        : null;
    this.count = BusDirections.databaseCounter(prisma);
  }

  get available(): boolean {
    return this.client !== null;
  }

  /** For tests: the same rules over another counter. */
  withCounter(count: RouteCounter): this {
    this.count = count;
    return this;
  }

  /**
   * Whether this route may be ordered now; counts the press when it may. Counted in the database
   * (shared by every API server, kept across restarts). If the count can't be read, no request is
   * made, so the bill stays capped.
   */
  async allow(
    scope: { tenantId: string; routeId: string },
    now = new Date(),
  ): Promise<'ok' | 'too_soon' | 'too_many'> {
    const day = now.toISOString().slice(0, 10);
    try {
      if ((await this.count(`route-order:gap:${scope.routeId}`, MIN_DRAW_GAP_MS)) > 1) {
        return 'too_soon';
      }
      const perSchool = await this.count(
        `route-order:school:${scope.tenantId}:${day}`,
        26 * 3_600_000,
      );
      return perSchool > MAX_DRAWS_PER_SCHOOL_DAY ? 'too_many' : 'ok';
    } catch (e) {
      this.logger.warn(
        `Route order allowance unavailable: ${e instanceof Error ? e.name : String(e)}`,
      );
      return 'too_many';
    }
  }

  /** Null when it can't be worked out (the office keeps the current order). */
  async optimize(school: LatLng, points: OrderPoint[]): Promise<OptimizedOrder | null> {
    if (!this.client || points.length === 0 || points.length > MAX_ORDER_POINTS) return null;
    try {
      const out = await this.client.send(
        new OptimizeWaypointsCommand({
          Origin: [school.lng, school.lat],
          Waypoints: points.map((p) => ({ Id: p.key, Position: [p.lng, p.lat] })),
          TravelMode: 'Car',
          OptimizeSequencingFor: 'FastestRoute',
        }),
      );
      return {
        ids: (out.OptimizedWaypoints ?? []).flatMap((w) => (w.Id ? [w.Id] : [])),
        distanceMetres: out.Distance ?? 0,
        durationSeconds: out.Duration ?? 0,
        unreachable: (out.ImpedingWaypoints ?? []).flatMap((w) => (w.Id ? [w.Id] : [])),
      };
    } catch (e) {
      this.logger.warn(`Route order failed: ${e instanceof Error ? e.name : String(e)}`);
      return null;
    }
  }
}
