import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TenantRepository } from '../../common/tenant.repository';
import { TenantContextStore } from '../../prisma/tenant-context';

/** The campus whose point the routes end at: the main campus, else the first one. */
const SCHOOL_CAMPUS = {
  where: { deletedAt: null },
  orderBy: [{ isMain: 'desc' as const }, { createdAt: 'asc' as const }],
};

export interface RouteOrderRow {
  points: string[] | null;
  distanceMetres: number | null;
  durationSeconds: number | null;
  path: [number, number][] | null;
  savedAt: Date | null;
  draftPoints: string[] | null;
  draftDistance: number | null;
  draftDuration: number | null;
  draftPath: [number, number][] | null;
}

const ORDER_SELECT = {
  points: true,
  distanceMetres: true,
  durationSeconds: true,
  path: true,
  savedAt: true,
  draftPoints: true,
  draftDistance: true,
  draftDuration: true,
  draftPath: true,
} satisfies Prisma.BusRouteOrderSelect;

function keys(v: Prisma.JsonValue | null): string[] | null {
  return Array.isArray(v) && v.every((k) => typeof k === 'string') ? v : null;
}

function line(v: Prisma.JsonValue | null): [number, number][] | null {
  return Array.isArray(v) ? (v as [number, number][]) : null;
}

function toRow(r: Prisma.BusRouteOrderGetPayload<{ select: typeof ORDER_SELECT }>): RouteOrderRow {
  return {
    points: keys(r.points),
    distanceMetres: r.distanceMetres,
    durationSeconds: r.durationSeconds,
    path: line(r.path),
    savedAt: r.savedAt,
    draftPoints: keys(r.draftPoints),
    draftDistance: r.draftDistance,
    draftDuration: r.draftDuration,
    draftPath: line(r.draftPath),
  };
}

/** A route's stops, the homes of its children with no shared stop, and its saved order. */
export interface RouteOrderData {
  stops: { id: string; name: string; sequence: number; lat: number | null; lng: number | null }[];
  homes: {
    studentId: string;
    firstNameEn: string;
    lastNameEn: string;
    firstNameAr: string;
    lastNameAr: string;
    lat: number;
    lng: number;
    updatedAt: Date;
  }[];
  order: RouteOrderRow | null;
}

const json = (v: unknown) => (v === null ? Prisma.DbNull : (v as Prisma.InputJsonValue));

/**
 * "Draw best route": the school's point and each route's saved order. Only keys are saved, and
 * coordinates are never written to the audit log.
 */
@Injectable()
export class RouteOrderRepository extends TenantRepository {
  school(): Promise<{ lat: number; lng: number } | null> {
    return this.run(async (tx) => {
      const c = await tx.campus.findFirst({ ...SCHOOL_CAMPUS, select: { lat: true, lng: true } });
      return c && c.lat !== null && c.lng !== null ? { lat: c.lat, lng: c.lng } : null;
    });
  }

  /** Marks where the school is. False when the school has no campus yet. */
  setSchool(lat: number, lng: number): Promise<boolean> {
    return this.run(async (tx, tenantId) => {
      const c = await tx.campus.findFirst({ ...SCHOOL_CAMPUS, select: { id: true } });
      if (!c) return false;
      await tx.campus.update({ where: { id: c.id }, data: { lat, lng } });
      await this.writeAudit(tx, tenantId, {
        action: 'bus.school_location.save',
        entityType: 'Campus',
        entityId: c.id,
      });
      return true;
    });
  }

  /** Null when the route does not exist (or was deleted). */
  data(routeId: string): Promise<RouteOrderData | null> {
    return this.run(async (tx) => {
      const route = await tx.busRoute.findFirst({
        where: { id: routeId, deletedAt: null },
        select: { id: true },
      });
      if (!route) return null;
      const [stops, riders, order] = await Promise.all([
        tx.busStop.findMany({
          where: { routeId },
          orderBy: { sequence: 'asc' },
          select: { id: true, name: true, sequence: true, lat: true, lng: true },
        }),
        tx.studentBusAssignment.findMany({
          where: {
            routeId,
            stopId: null,
            student: {
              deletedAt: null,
              status: 'ACTIVE',
              homeLocation: { is: { confirmedAt: { not: null } } },
            },
          },
          select: {
            student: {
              select: {
                id: true,
                firstNameEn: true,
                lastNameEn: true,
                firstNameAr: true,
                lastNameAr: true,
                homeLocation: { select: { lat: true, lng: true, updatedAt: true } },
              },
            },
          },
        }),
        tx.busRouteOrder.findFirst({ where: { routeId }, select: ORDER_SELECT }),
      ]);
      return {
        stops,
        homes: riders.flatMap(({ student: s }) =>
          s.homeLocation
            ? [
                {
                  studentId: s.id,
                  firstNameEn: s.firstNameEn,
                  lastNameEn: s.lastNameEn,
                  firstNameAr: s.firstNameAr,
                  lastNameAr: s.lastNameAr,
                  lat: s.homeLocation.lat,
                  lng: s.homeLocation.lng,
                  updatedAt: s.homeLocation.updatedAt,
                },
              ]
            : [],
        ),
        order: order ? toRow(order) : null,
      };
    });
  }

  /** Keeps the last "Draw best route" answer until it is saved or drawn again. */
  saveDraft(
    routeId: string,
    draft: {
      keys: string[];
      distanceMetres: number;
      durationSeconds: number;
      path: [number, number][] | null;
    },
  ): Promise<void> {
    return this.run(async (tx, tenantId) => {
      const data = {
        draftPoints: draft.keys,
        draftDistance: Math.round(draft.distanceMetres),
        draftDuration: Math.round(draft.durationSeconds),
        draftPath: json(draft.path),
        draftAt: new Date(),
      };
      await tx.busRouteOrder.upsert({
        where: { routeId },
        create: { tenantId, routeId, ...data },
        update: data,
      });
    });
  }

  /** Saves the office's order; drivers follow it from their next look at the route. */
  save(
    routeId: string,
    order: {
      keys: string[];
      distanceMetres: number | null;
      durationSeconds: number | null;
      path: [number, number][] | null;
    },
  ): Promise<void> {
    return this.run(async (tx, tenantId) => {
      const data = {
        points: order.keys,
        distanceMetres: order.distanceMetres === null ? null : Math.round(order.distanceMetres),
        durationSeconds: order.durationSeconds === null ? null : Math.round(order.durationSeconds),
        path: json(order.path),
        savedAt: new Date(),
        savedByUserId: TenantContextStore.get()?.actorUserId ?? null,
        draftPoints: Prisma.DbNull,
        draftDistance: null,
        draftDuration: null,
        draftPath: Prisma.DbNull,
        draftAt: null,
      };
      const row = await tx.busRouteOrder.upsert({
        where: { routeId },
        create: { tenantId, routeId, ...data },
        update: data,
        select: { id: true },
      });
      await this.writeAudit(tx, tenantId, {
        action: 'bus.route_order.save',
        entityType: 'BusRouteOrder',
        entityId: row.id,
        metadata: { routeId, points: order.keys.length },
      });
    });
  }

  /** Back to the straight-line order (the office stops using a saved order). */
  clear(routeId: string): Promise<boolean> {
    return this.run(async (tx, tenantId) => {
      const { count } = await tx.busRouteOrder.deleteMany({ where: { routeId } });
      if (count > 0) {
        await this.writeAudit(tx, tenantId, {
          action: 'bus.route_order.clear',
          entityType: 'BusRoute',
          entityId: routeId,
        });
      }
      return count > 0;
    });
  }
}
