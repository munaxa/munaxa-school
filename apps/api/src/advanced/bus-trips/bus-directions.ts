import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CalculateRoutesCommand, GeoRoutesClient } from '@aws-sdk/client-geo-routes';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Road directions for the Driver app (owner, 27 Dec 2026): the road path from the bus to its
 * next stops, drawn on Munaxa's own map inside the app (never another maps app). Amazon Location
 * Service calculates it in the same region as everything else; it receives only the points, never
 * a child's name. Priced per route asked (Core car routes), so a phone asks once for all of a
 * trip's remaining stops and again only when the bus leaves the path.
 */

/** Most stops on one route request: Amazon Location takes up to 25 waypoints. */
export const MAX_ROUTE_STOPS = 20;
/** At most one route request per bus in this long. */
export const MIN_ROUTE_GAP_MS = 20_000;
/** At most this many route requests per bus per day (about 3 trips of 40). */
export const MAX_ROUTES_PER_BUS_DAY = 120;
/** And per school per day, whatever the number of buses (worst case about $1 a day). */
export const MAX_ROUTES_PER_SCHOOL_DAY = 2_000;
/** Day counters are kept a little over a day, then swept with the other counters. */
const DAY_WINDOW_MS = 26 * 3_600_000;

/**
 * Counts one request against `key` in a fixed window of `windowMs` and answers the count so far.
 * Shared by every API server (security review M-1: an in-memory count reset on restart and on
 * every new trip).
 */
export type RouteCounter = (key: string, windowMs: number) => Promise<number>;

export interface RouteLeg {
  /** The stop this leg ends at (a shared stop's id, or `home:<studentId>`). */
  to: string;
  distanceMetres: number;
  durationSeconds: number;
  /** [lng, lat] pairs along the road. */
  path: [number, number][];
}

export interface DrivingRoute {
  distanceMetres: number;
  durationSeconds: number;
  legs: RouteLeg[];
}

export interface RoutePoint {
  key: string;
  lat: number;
  lng: number;
}

@Injectable()
export class BusDirections {
  private readonly logger = new Logger(BusDirections.name);
  private readonly enabled: boolean;
  private readonly client: GeoRoutesClient | null;
  private count: RouteCounter;

  constructor(config: ConfigService, prisma: PrismaService) {
    this.enabled = config.get<string>('BUS_DIRECTIONS') === '1';
    this.client = this.enabled
      ? new GeoRoutesClient({ region: config.get<string>('AWS_REGION') ?? 'eu-central-1' })
      : null;
    this.count = BusDirections.databaseCounter(prisma);
  }

  /** The shared counter in `RateLimitCounter` (not tenant data, so no tenant context needed). */
  static databaseCounter(prisma: PrismaService): RouteCounter {
    return async (key, windowMs) => {
      const rows = await prisma.$queryRaw<{ hits: number }[]>`
        INSERT INTO "RateLimitCounter" AS c ("key", "hits", "windowEndsAt", "blockedUntil")
        VALUES (${key}, 1, now() + make_interval(secs => ${windowMs}::double precision / 1000), NULL)
        ON CONFLICT ("key") DO UPDATE SET
          "hits" = CASE WHEN c."windowEndsAt" <= now() THEN 1 ELSE c."hits" + 1 END,
          "windowEndsAt" = CASE
            WHEN c."windowEndsAt" <= now()
              THEN now() + make_interval(secs => ${windowMs}::double precision / 1000)
            ELSE c."windowEndsAt"
          END
        RETURNING "hits"
      `;
      return rows[0]?.hits ?? Number.MAX_SAFE_INTEGER;
    };
  }

  /** For tests: the same rules over another counter. */
  withCounter(count: RouteCounter): this {
    this.count = count;
    return this;
  }

  get available(): boolean {
    return this.enabled;
  }

  /**
   * Whether this bus may ask now; counts the request when it may. Counted per bus and per
   * school and day in the database, so ending and starting trips or restarting the API gives no
   * new allowance. If the count can't be read, no route is asked (the bill stays capped).
   */
  async allow(
    scope: { tenantId: string; busId: string },
    now = new Date(),
  ): Promise<'ok' | 'too_soon' | 'too_many'> {
    const day = now.toISOString().slice(0, 10);
    try {
      if ((await this.count(`bus-route:gap:${scope.busId}`, MIN_ROUTE_GAP_MS)) > 1) {
        return 'too_soon';
      }
      const perBus = await this.count(`bus-route:bus:${scope.busId}:${day}`, DAY_WINDOW_MS);
      if (perBus > MAX_ROUTES_PER_BUS_DAY) return 'too_many';
      const perSchool = await this.count(
        `bus-route:school:${scope.tenantId}:${day}`,
        DAY_WINDOW_MS,
      );
      if (perSchool > MAX_ROUTES_PER_SCHOOL_DAY) return 'too_many';
      return 'ok';
    } catch (e) {
      this.logger.warn(`Route allowance unavailable: ${e instanceof Error ? e.name : String(e)}`);
      return 'too_many';
    }
  }

  /** The road path from `from` through `stops` in order. Null when it can't be worked out. */
  async route(
    from: { lat: number; lng: number },
    stops: RoutePoint[],
  ): Promise<DrivingRoute | null> {
    if (!this.client || stops.length === 0) return null;
    const last = stops[stops.length - 1]!;
    try {
      const out = await this.client.send(
        new CalculateRoutesCommand({
          Origin: [from.lng, from.lat],
          Destination: [last.lng, last.lat],
          Waypoints: stops.slice(0, -1).map((s) => ({ Position: [s.lng, s.lat] })),
          TravelMode: 'Car',
          LegGeometryFormat: 'Simple',
          LegAdditionalFeatures: ['Summary'],
        }),
      );
      const route = out.Routes?.[0];
      if (!route?.Legs) return null;
      const legs: RouteLeg[] = route.Legs.map((leg, i) => {
        const summary = leg.VehicleLegDetails?.Summary?.Overview;
        return {
          to: stops[i]?.key ?? last.key,
          distanceMetres: summary?.Distance ?? 0,
          durationSeconds: summary?.Duration ?? 0,
          path: (leg.Geometry?.LineString ?? []).map((p) => [p[0]!, p[1]!] as [number, number]),
        };
      });
      return {
        distanceMetres: route.Summary?.Distance ?? legs.reduce((s, l) => s + l.distanceMetres, 0),
        durationSeconds: route.Summary?.Duration ?? legs.reduce((s, l) => s + l.durationSeconds, 0),
        legs,
      };
    } catch (e) {
      this.logger.warn(`Route calculation failed: ${e instanceof Error ? e.name : String(e)}`);
      return null;
    }
  }
}
