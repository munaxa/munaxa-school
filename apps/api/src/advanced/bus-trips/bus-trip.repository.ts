import { Injectable } from '@nestjs/common';
import type { BusTrip, BusTripEndReason, Prisma } from '@prisma/client';
import { TenantRepository } from '../../common/tenant.repository';
import type { TxClient } from '../../prisma/tenant.helpers';
import { TenantContextStore } from '../../prisma/tenant-context';
import {
  filterPoints,
  idleAnchor,
  IDLE_END_MS,
  isExpired,
  isIdle,
  MAX_TRIP_MS,
  POINT_RETENTION_DAYS,
  type IncomingPoint,
} from './bus-trip.logic';

export type StartOutcome =
  | { kind: 'started' | 'resumed'; trip: BusTrip }
  | { kind: 'not_your_bus' }
  | { kind: 'busy' }
  | { kind: 'wrong_round' };

export type PointsOutcome =
  { kind: 'stored'; accepted: number; dropped: number } | { kind: 'not_found' } | { kind: 'ended' };

export type EndOutcome = { kind: 'ended'; trip: BusTrip } | { kind: 'not_found' };

/** Open (not ended) trips: what "live" means. Expired ones are closed before they are read. */
const OPEN = { endedAt: null } satisfies Prisma.BusTripWhereInput;

const TRIP_LIVE_SELECT = {
  id: true,
  tripRound: true,
  startedAt: true,
  lastLat: true,
  lastLng: true,
  lastHeading: true,
  lastAt: true,
} satisfies Prisma.BusTripSelect;

export type LiveTrip = Prisma.BusTripGetPayload<{ select: typeof TRIP_LIVE_SELECT }>;

@Injectable()
export class BusTripRepository extends TenantRepository {
  /** The Employee record of the signed-in user, if any. */
  myEmployee(): Promise<{
    id: string;
    firstNameEn: string;
    lastNameEn: string;
    firstNameAr: string;
    lastNameAr: string;
  } | null> {
    const userId = TenantContextStore.get()?.actorUserId;
    if (!userId) return Promise.resolve(null);
    return this.run((tx) =>
      tx.employee.findFirst({
        where: { userId, deletedAt: null },
        select: {
          id: true,
          firstNameEn: true,
          lastNameEn: true,
          firstNameAr: true,
          lastNameAr: true,
        },
      }),
    );
  }

  /** The buses assigned to this driver, with their route, stops and open trip. */
  driverBuses(employeeId: string) {
    return this.run(async (tx) => {
      await this.closeExpired(tx);
      return tx.bus.findMany({
        where: { driverId: employeeId, deletedAt: null },
        orderBy: { plateNumber: 'asc' },
        select: {
          id: true,
          plateNumber: true,
          label: true,
          tripRound: true,
          route: {
            select: {
              id: true,
              name: true,
              morningTime: true,
              round1Time: true,
              round2Time: true,
              disabledAt: true,
              stops: {
                orderBy: { sequence: 'asc' },
                select: {
                  id: true,
                  name: true,
                  sequence: true,
                  lat: true,
                  lng: true,
                  pickupTime: true,
                },
              },
            },
          },
          trips: { where: OPEN, select: { ...TRIP_LIVE_SELECT, driverId: true }, take: 1 },
        },
      });
    });
  }

  /** Start a trip on a bus assigned to this driver (or hand back their own open trip). */
  startTrip(employeeId: string, busId: string, tripRound: number | null): Promise<StartOutcome> {
    return this.runSerialized(`bus-trip:${busId}`, async (tx, tenantId) => {
      await this.closeExpired(tx, busId);
      const bus = await tx.bus.findFirst({
        where: { id: busId, deletedAt: null, driverId: employeeId },
        select: { id: true, routeId: true, tripRound: true },
      });
      if (!bus) return { kind: 'not_your_bus' };
      // A bus kept for one afternoon trip can't run the other one (its families would see it).
      if (
        tripRound !== null &&
        tripRound !== 0 &&
        bus.tripRound !== null &&
        tripRound !== bus.tripRound
      ) {
        return { kind: 'wrong_round' };
      }
      const open = await tx.busTrip.findFirst({ where: { busId, ...OPEN } });
      if (open) {
        return open.driverId === employeeId ? { kind: 'resumed', trip: open } : { kind: 'busy' };
      }
      const trip = await tx.busTrip.create({
        data: {
          tenantId,
          busId,
          driverId: employeeId,
          routeId: bus.routeId,
          tripRound: tripRound ?? bus.tripRound ?? null,
        },
      });
      // Retention: points older than POINT_RETENTION_DAYS go when this school starts a trip, so a
      // school that tracks keeps at most that much history, without a separate background job.
      await tx.busTripPoint.deleteMany({
        where: { recordedAt: { lt: new Date(Date.now() - POINT_RETENTION_DAYS * 86_400_000) } },
      });
      await this.writeAudit(tx, tenantId, {
        action: 'bus.trip.start',
        entityType: 'BusTrip',
        entityId: trip.id,
        metadata: { busId, tripRound: trip.tripRound },
      });
      return { kind: 'started', trip };
    });
  }

  /** Store the plausible points of this driver's open trip. */
  addPoints(employeeId: string, tripId: string, points: IncomingPoint[]): Promise<PointsOutcome> {
    return this.run(async (tx, tenantId) => {
      // Lock the trip row: two uploads from the same phone are applied one after the other.
      await tx.$queryRaw`SELECT "id" FROM "BusTrip" WHERE "id" = ${tripId}::uuid FOR UPDATE`;
      const trip = await tx.busTrip.findFirst({
        where: { id: tripId, driverId: employeeId },
        include: { bus: { select: { driverId: true, deletedAt: true } } },
      });
      if (!trip) return { kind: 'not_found' };
      const now = new Date();
      if (trip.endedAt) return { kind: 'ended' };
      if (isExpired(trip.startedAt, now)) {
        await this.end(tx, trip, 'TIMEOUT');
        return { kind: 'ended' };
      }
      // The office moved the bus to another driver (or removed it): this phone stops sharing.
      if (trip.bus.driverId !== employeeId || trip.bus.deletedAt) {
        await this.end(tx, trip, 'OFFICE');
        return { kind: 'ended' };
      }

      const last =
        trip.lastLat !== null && trip.lastLng !== null && trip.lastAt
          ? { lat: trip.lastLat, lng: trip.lastLng, at: trip.lastAt }
          : null;
      const kept = filterPoints(points, { startedAt: trip.startedAt, last }, now);
      const newest = kept[kept.length - 1];
      const anchor = idleAnchor(
        trip.anchorLat !== null && trip.anchorLng !== null && trip.movedAt
          ? { lat: trip.anchorLat, lng: trip.anchorLng, at: trip.movedAt }
          : null,
        kept,
        trip.startedAt,
      );
      if (newest) {
        await tx.busTripPoint.createMany({
          data: kept.map((p) => ({
            tenantId,
            tripId,
            lat: p.lat,
            lng: p.lng,
            accuracy: p.accuracy ?? null,
            speed: p.speed ?? null,
            heading: p.heading ?? null,
            recordedAt: p.recordedAt,
          })),
        });
        await tx.busTrip.update({
          where: { id: tripId },
          data: {
            lastLat: newest.lat,
            lastLng: newest.lng,
            lastHeading: newest.heading ?? null,
            lastAt: newest.recordedAt,
            anchorLat: anchor?.lat ?? null,
            anchorLng: anchor?.lng ?? null,
            movedAt: anchor?.at ?? null,
            pointCount: { increment: kept.length },
          },
        });
        await tx.bus.update({
          where: { id: trip.busId },
          data: { lastLat: newest.lat, lastLng: newest.lng, lastSeenAt: newest.recordedAt },
        });
      }
      // A forgotten End trip: the bus has stood still for IDLE_END_MS. End it, so the driver's own
      // movements after school are never shared (security review M-2); the phone stops on 409.
      if (isIdle(anchor?.at ?? null, trip.startedAt, now)) {
        await this.end(tx, trip, 'IDLE');
        return { kind: 'ended' };
      }
      return { kind: 'stored', accepted: kept.length, dropped: points.length - kept.length };
    });
  }

  /** End a trip: by its driver (`employeeId`), or by the office (null). */
  endTrip(tripId: string, employeeId: string | null): Promise<EndOutcome> {
    return this.run(async (tx) => {
      const trip = await tx.busTrip.findFirst({
        where: { id: tripId, ...(employeeId ? { driverId: employeeId } : {}) },
      });
      if (!trip) return { kind: 'not_found' };
      if (trip.endedAt) return { kind: 'ended', trip };
      const reason: BusTripEndReason = isExpired(trip.startedAt, new Date())
        ? 'TIMEOUT'
        : employeeId
          ? 'DRIVER'
          : 'OFFICE';
      return { kind: 'ended', trip: await this.end(tx, trip, reason) };
    });
  }

  /** What a family sees for one student: route, stop, and the live position of its bus(es). */
  studentBus(studentId: string) {
    return this.run(async (tx) => {
      await this.closeExpired(tx);
      const assignment = await tx.studentBusAssignment.findFirst({
        where: { studentId, route: { deletedAt: null } },
        select: {
          tripRound: true,
          route: {
            select: { id: true, name: true, morningTime: true, round1Time: true, round2Time: true },
          },
          stop: { select: { name: true, lat: true, lng: true, pickupTime: true } },
        },
      });
      if (!assignment) return null;
      const buses = await tx.bus.findMany({
        where: { routeId: assignment.route.id, deletedAt: null },
        orderBy: { plateNumber: 'asc' },
        select: {
          id: true,
          plateNumber: true,
          label: true,
          tripRound: true,
          trips: { where: OPEN, select: TRIP_LIVE_SELECT, take: 1 },
        },
      });
      return { assignment, buses };
    });
  }

  /** Every bus with its driver and open trip (the office's Live buses page). */
  liveBuses() {
    return this.run(async (tx) => {
      await this.closeExpired(tx);
      return tx.bus.findMany({
        where: { deletedAt: null },
        orderBy: { plateNumber: 'asc' },
        select: {
          id: true,
          plateNumber: true,
          label: true,
          tripRound: true,
          route: { select: { id: true, name: true } },
          driver: {
            select: {
              id: true,
              firstNameEn: true,
              lastNameEn: true,
              firstNameAr: true,
              lastNameAr: true,
              personalPhone: true,
            },
          },
          trips: { where: OPEN, select: TRIP_LIVE_SELECT, take: 1 },
        },
      });
    });
  }

  /** Trips that started in [from, to), newest first, optionally for one bus. */
  listTrips(from: Date, to: Date, busId?: string) {
    return this.run(async (tx) => {
      await this.closeExpired(tx);
      return tx.busTrip.findMany({
        where: { startedAt: { gte: from, lt: to }, ...(busId ? { busId } : {}) },
        orderBy: { startedAt: 'desc' },
        take: 500,
        select: {
          id: true,
          busId: true,
          tripRound: true,
          startedAt: true,
          endedAt: true,
          endReason: true,
          pointCount: true,
          bus: { select: { plateNumber: true, label: true } },
          driver: {
            select: { firstNameEn: true, lastNameEn: true, firstNameAr: true, lastNameAr: true },
          },
        },
      });
    });
  }

  /** The stored path of one trip, oldest first. */
  tripPoints(tripId: string) {
    return this.run(async (tx) => {
      const trip = await tx.busTrip.findFirst({ where: { id: tripId }, select: { id: true } });
      if (!trip) return null;
      return tx.busTripPoint.findMany({
        where: { tripId },
        orderBy: { recordedAt: 'asc' },
        take: 5_000,
        select: { lat: true, lng: true, speed: true, heading: true, recordedAt: true },
      });
    });
  }

  /**
   * Close this school's open trips (all buses, or one) that ran past the automatic stop, or whose
   * bus has not moved (or sent anything) for IDLE_END_MS: a phone that died or was forgotten.
   */
  private async closeExpired(tx: TxClient, busId?: string): Promise<void> {
    const now = Date.now();
    const cutoff = new Date(now - MAX_TRIP_MS);
    const idleCutoff = new Date(now - IDLE_END_MS);
    const stale = await tx.busTrip.findMany({
      where: {
        ...OPEN,
        ...(busId ? { busId } : {}),
        OR: [
          { startedAt: { lte: cutoff } },
          { movedAt: { lte: idleCutoff } },
          { movedAt: null, startedAt: { lte: idleCutoff } },
        ],
      },
    });
    for (const trip of stale) {
      await this.end(tx, trip, isExpired(trip.startedAt, new Date(now)) ? 'TIMEOUT' : 'IDLE');
    }
  }

  private async end(tx: TxClient, trip: BusTrip, reason: BusTripEndReason): Promise<BusTrip> {
    const now = new Date();
    const endedAt = reason === 'TIMEOUT' ? new Date(trip.startedAt.getTime() + MAX_TRIP_MS) : now;
    // The live position goes with the trip (review L-5): only the 30-day path stays, office only.
    const ended = await tx.busTrip.update({
      where: { id: trip.id },
      data: {
        endedAt,
        endReason: reason,
        lastLat: null,
        lastLng: null,
        lastHeading: null,
        anchorLat: null,
        anchorLng: null,
      },
    });
    await tx.bus.updateMany({
      where: { id: trip.busId },
      data: { lastLat: null, lastLng: null, lastSeenAt: null },
    });
    await this.writeAudit(tx, trip.tenantId, {
      action: 'bus.trip.end',
      entityType: 'BusTrip',
      entityId: trip.id,
      metadata: { reason },
    });
    return ended;
  }
}
