import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CalculateRoutesCommand, GeoRoutesClient } from '@aws-sdk/client-geo-routes';

/**
 * Road directions for the Driver app (owner, 27 Dec 2026): the road path from the bus to its
 * next stops, drawn on Munaxa's own map inside the app (never another maps app). Amazon Location
 * Service calculates it in the same region as everything else; it receives only the points, never
 * a child's name. Priced per route asked (Core car routes), so a phone asks once for all of a
 * trip's remaining stops and again only when the bus leaves the path.
 */

/** Most stops on one route request: Amazon Location takes up to 25 waypoints. */
export const MAX_ROUTE_STOPS = 20;
/** At most this many route requests per trip (a phone that keeps asking can't run up a bill). */
export const MAX_ROUTES_PER_TRIP = 40;
/** And at least this long between two of them. */
export const MIN_ROUTE_GAP_MS = 20_000;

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
  /** Requests per trip (in this API instance). */
  private readonly asked = new Map<string, { count: number; lastAt: number }>();

  constructor(config: ConfigService) {
    this.enabled = config.get<string>('BUS_DIRECTIONS') === '1';
    this.client = this.enabled
      ? new GeoRoutesClient({ region: config.get<string>('AWS_REGION') ?? 'eu-central-1' })
      : null;
  }

  get available(): boolean {
    return this.enabled;
  }

  /** Whether this trip may ask now; counts the request when it may. */
  allow(tripId: string, now = Date.now()): 'ok' | 'too_soon' | 'too_many' {
    const seen = this.asked.get(tripId);
    if (seen && seen.count >= MAX_ROUTES_PER_TRIP) return 'too_many';
    if (seen && now - seen.lastAt < MIN_ROUTE_GAP_MS) return 'too_soon';
    this.asked.set(tripId, { count: (seen?.count ?? 0) + 1, lastAt: now });
    // Trips last at most 3 hours: forget old ones now and then.
    if (this.asked.size > 5_000) {
      for (const [id, v] of this.asked) if (now - v.lastAt > 4 * 3_600_000) this.asked.delete(id);
    }
    return 'ok';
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
