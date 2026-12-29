import { Injectable } from '@nestjs/common';
import { Prisma, type BusTrip, type BusTripEndReason } from '@prisma/client';
import { TenantRepository } from '../../common/tenant.repository';
import type { TxClient } from '../../prisma/tenant.helpers';
import { TenantContextStore } from '../../prisma/tenant-context';
import {
  canMark,
  eventKind,
  filterPoints,
  LATE_MARK_MS,
  markEvent,
  riderStatus,
  servesRound,
  skipCovers,
  type BusEvent,
  type MarkKind,
  type RiderStatus,
  idleAnchor,
  IDLE_END_MS,
  isExpired,
  isIdle,
  MAX_TRIP_MS,
  POINT_RETENTION_DAYS,
  type IncomingPoint,
} from './bus-trip.logic';
import { routeOrder } from '../route-order/route-order.logic';

export type StartOutcome =
  | { kind: 'started' | 'resumed'; trip: BusTrip }
  | { kind: 'not_your_bus' }
  | { kind: 'busy' }
  | { kind: 'wrong_round' };

export type PointsOutcome =
  | { kind: 'stored'; accepted: number; dropped: number }
  | { kind: 'not_found' }
  | { kind: 'ended' };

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

/** A family's view of an open trip: the live fields and the kept road path (cut in the service). */
const TRIP_FAMILY_SELECT = {
  ...TRIP_LIVE_SELECT,
  roadAhead: true,
  roadAheadAt: true,
} satisfies Prisma.BusTripSelect;

const PERSON_NAME = {
  firstNameEn: true,
  lastNameEn: true,
  firstNameAr: true,
  lastNameAr: true,
} satisfies Prisma.EmployeeSelect;

/** A stop on the driver's list: a shared stop, or a child's home (door to door). */
export interface RiderStop {
  id: string;
  name: string;
  sequence: number;
  pickupTime: string | null;
  lat: number | null;
  lng: number | null;
  home: boolean;
}

/** The id the apps use for a child's home as a stop. */
export const homeStopId = (studentId: string) => `home:${studentId}`;

/** A child picked up at home, on the driver's route list. */
export interface RouteHome {
  studentId: string;
  firstNameEn: string;
  firstNameAr: string;
  lat: number;
  lng: number;
}

/** A route's pickup list (shared stops and homes, morning order) and each one's place in it. */
interface RoutePlan {
  stops: (RiderStop & { student: { firstNameEn: string; firstNameAr: string } | null })[];
  order: Map<string, number>;
  homeById: Map<string, RouteHome>;
}

/** One child on a trip's list, as the Driver app shows it. */
export interface Rider {
  studentId: string;
  firstNameEn: string;
  lastNameEn: string;
  firstNameAr: string;
  lastNameAr: string;
  gradeEn: string | null;
  gradeAr: string | null;
  /**
   * Where the bus picks the child up: their shared stop, or (with no shared stop) their home as
   * the office saved it (`home` true). `sequence` is the morning order of the whole route.
   */
  stop: RiderStop | null;
  status: RiderStatus;
  /** When the latest tap for this child on this trip was made. */
  markedAt: Date | null;
  /** The parent said the child is not riding this trip today. */
  notRiding: boolean;
  /** A teacher marked the child absent today (shown on the afternoon list). */
  absentToday: boolean;
}

export interface TripRiders {
  trip: { id: string; tripRound: number | null; busId: string; startedAt: Date };
  /** True when the signed-in person is the one who ticks the children on this bus. */
  canMark: boolean;
  riders: Rider[];
}

export type TripAccess =
  | {
      kind: 'ok';
      trip: BusTrip;
      marker: boolean;
      busRound: number | null;
      routeId: string | null;
      /** Set when the trip has ended (taps may still arrive for a short while). */
      endedAt: Date | null;
    }
  | { kind: 'not_found' }
  | { kind: 'ended' };

export type MarkOutcome =
  | {
      kind: 'ok';
      created: { studentId: string; event: BusEvent; at: Date }[];
      /** Taps not stored: the child is not on this trip, or the tap no longer fits. */
      skipped: string[];
      busId: string;
      riders: Rider[];
    }
  | { kind: 'not_found' }
  | { kind: 'ended' }
  | { kind: 'not_marker' }
  | { kind: 'conflict' };

/** A student's day on a calendar (UTC midnight of the school's day). */
export function dayDate(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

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

  /**
   * The buses this person drives or assists on, with their route, stops and open trip. A bus
   * assistant sees the open trip of whoever drives it (they follow the driver's trip).
   */
  driverBuses(employeeId: string) {
    return this.run(async (tx) => {
      await this.closeExpired(tx);
      const buses = await tx.bus.findMany({
        where: { OR: [{ driverId: employeeId }, { assistantId: employeeId }], deletedAt: null },
        orderBy: { plateNumber: 'asc' },
        select: {
          id: true,
          plateNumber: true,
          label: true,
          tripRound: true,
          driverId: true,
          assistantId: true,
          driver: { select: PERSON_NAME },
          assistant: { select: PERSON_NAME },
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
      // Children with no shared stop are picked up at home: their homes join the route's stops,
      // in one pickup order (only homes the office saved or confirmed; never a parent's point
      // still waiting).
      // Each bus lists only the homes of children on its own round (security review L-1).
      const plans = new Map<string, RoutePlan>();
      for (const bus of buses) {
        if (bus.route) {
          plans.set(
            bus.id,
            await this.routePlan(tx, bus.route.id, {
              busRound: bus.tripRound,
              tripRound: bus.trips[0]?.tripRound ?? null,
            }),
          );
        }
      }
      return buses.map((bus) => ({
        ...bus,
        route: bus.route ? { ...bus.route, stops: plans.get(bus.id)!.stops } : null,
      }));
    });
  }

  /**
   * A route's pickup list: its shared stops and the homes of its children who have no shared
   * stop, in morning order (`sequence` from 1), plus each stop's order by id. Only homes of
   * children this bus and trip carry (`servesRound`, as for the riders).
   */
  private async routePlan(
    tx: TxClient,
    routeId: string,
    round: { busRound: number | null; tripRound: number | null },
  ): Promise<RoutePlan> {
    const [stops, homeless, saved, campus] = await Promise.all([
      tx.busStop.findMany({
        where: { routeId },
        orderBy: { sequence: 'asc' },
        select: { id: true, name: true, sequence: true, lat: true, lng: true, pickupTime: true },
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
          tripRound: true,
          student: {
            select: {
              id: true,
              firstNameEn: true,
              firstNameAr: true,
              homeLocation: { select: { lat: true, lng: true } },
            },
          },
        },
      }),
      tx.busRouteOrder.findFirst({
        where: { routeId, savedAt: { not: null } },
        select: { points: true },
      }),
      tx.campus.findFirst({
        where: { deletedAt: null },
        orderBy: [{ isMain: 'desc' }, { createdAt: 'asc' }],
        select: { lat: true, lng: true },
      }),
    ]);
    const homes: RouteHome[] = homeless
      .filter(
        (a) => a.student.homeLocation && servesRound(a.tripRound, round.busRound, round.tripRound),
      )
      .map((a) => ({
        studentId: a.student.id,
        firstNameEn: a.student.firstNameEn,
        firstNameAr: a.student.firstNameAr,
        lat: a.student.homeLocation!.lat,
        lng: a.student.homeLocation!.lng,
      }));
    // The office's saved order ("Draw best route") when there is one, otherwise nearest stops.
    const savedKeys =
      Array.isArray(saved?.points) && saved.points.every((k) => typeof k === 'string')
        ? saved.points
        : null;
    const school =
      campus && campus.lat !== null && campus.lng !== null
        ? { lat: campus.lat, lng: campus.lng }
        : null;
    const keys = routeOrder(stops, homes, savedKeys, school);
    const order = new Map<string, number>();
    const stopById = new Map(stops.map((st) => [st.id, st]));
    // By student id (the riders look a child's home up by it); the list's keys are home stop ids.
    const homeById = new Map(homes.map((h) => [h.studentId, h]));
    const homeByKey = new Map(homes.map((h) => [homeStopId(h.studentId), h]));
    const list: RoutePlan['stops'] = [];
    for (const [i, key] of keys.entries()) {
      const at = i + 1;
      const st = stopById.get(key);
      if (st) {
        order.set(st.id, at);
        list.push({ ...st, sequence: at, home: false, student: null });
      } else {
        const h = homeByKey.get(key);
        if (!h) continue;
        const id = key;
        order.set(id, at);
        list.push({
          id,
          name: '',
          sequence: at,
          pickupTime: null,
          lat: h.lat,
          lng: h.lng,
          home: true,
          student: { firstNameEn: h.firstNameEn, firstNameAr: h.firstNameAr },
        });
      }
    }
    return { stops: list, order, homeById };
  }

  // --- The student list ----------------------------------------------------------------------

  /** The first school's timezone (a school's day for not-riding days and teacher marks). */
  schoolTimezone(): Promise<string> {
    return this.run(async (tx) => {
      const school = await tx.school.findFirst({ select: { timezone: true } });
      return school?.timezone ?? 'Asia/Amman';
    });
  }

  /**
   * A trip the signed-in person may see: its driver or the bus's assistant. `marker` is whether
   * they tick the children (the assistant when the bus has one, otherwise the driver).
   */
  /**
   * Who may see or tick a trip: its driver (while still the bus's driver) or the bus assistant.
   * `late` lets taps made on a phone just before the trip ended still arrive (sent when signal
   * came back, or by the phone flushing as the trip ends).
   */
  private async tripAccess(
    tx: TxClient,
    employeeId: string,
    tripId: string,
    opts: { late?: boolean } = {},
  ): Promise<TripAccess> {
    const trip = await tx.busTrip.findFirst({
      where: { id: tripId },
      include: {
        bus: {
          select: {
            driverId: true,
            assistantId: true,
            deletedAt: true,
            tripRound: true,
            routeId: true,
          },
        },
      },
    });
    if (!trip || trip.bus.deletedAt) return { kind: 'not_found' };
    // A driver the office moved off the bus loses the trip at once (security review L-2).
    const isDriver = trip.driverId === employeeId && trip.bus.driverId === employeeId;
    const isAssistant = trip.bus.assistantId === employeeId;
    if (!isDriver && !isAssistant) return { kind: 'not_found' };
    const now = new Date();
    const endedAt =
      trip.endedAt ??
      (isExpired(trip.startedAt, now) ? new Date(trip.startedAt.getTime() + MAX_TRIP_MS) : null);
    if (endedAt && !(opts.late && now.getTime() - endedAt.getTime() <= LATE_MARK_MS)) {
      return { kind: 'ended' };
    }
    const marker = trip.bus.assistantId ? isAssistant : isDriver;
    return {
      kind: 'ok',
      trip,
      marker,
      busRound: trip.bus.tripRound,
      routeId: trip.routeId ?? trip.bus.routeId,
      endedAt,
    };
  }

  /** The children of a trip with where each one is. */
  private async riders(tx: TxClient, access: Extract<TripAccess, { kind: 'ok' }>, day: string) {
    const { trip, busRound, routeId } = access;
    if (!routeId) return [];
    const date = dayDate(day);
    const assignments = await tx.studentBusAssignment.findMany({
      where: { routeId, student: { deletedAt: null, status: 'ACTIVE' } },
      select: {
        tripRound: true,
        stop: {
          select: { id: true, name: true, sequence: true, pickupTime: true, lat: true, lng: true },
        },
        student: {
          select: {
            id: true,
            firstNameEn: true,
            lastNameEn: true,
            firstNameAr: true,
            lastNameAr: true,
            section: { select: { grade: { select: { nameEn: true, nameAr: true } } } },
          },
        },
      },
    });
    const riding = assignments.filter((a) => servesRound(a.tripRound, busRound, trip.tripRound));
    const ids = riding.map((a) => a.student.id);
    if (ids.length === 0) return [];
    const plan = await this.routePlan(tx, routeId, { busRound, tripRound: trip.tripRound });
    const stopOf = (a: (typeof riding)[number]): RiderStop | null => {
      if (a.stop) {
        return { ...a.stop, sequence: plan.order.get(a.stop.id) ?? a.stop.sequence, home: false };
      }
      const home = plan.homeById.get(a.student.id);
      if (!home) return null;
      const id = homeStopId(a.student.id);
      return {
        id,
        name: '',
        sequence: plan.order.get(id) ?? 9_999,
        pickupTime: null,
        lat: home.lat,
        lng: home.lng,
        home: true,
      };
    };
    const [events, skips, marks] = await Promise.all([
      tx.busAttendanceEvent.findMany({
        where: { tripId: trip.id, studentId: { in: ids } },
        orderBy: { occurredAt: 'asc' },
        select: { studentId: true, eventType: true, occurredAt: true },
      }),
      tx.studentBusSkip.findMany({
        where: { studentId: { in: ids }, date },
        select: { studentId: true, morning: true, afternoon: true },
      }),
      tx.studentAttendance.findMany({
        where: { studentId: { in: ids }, date },
        select: { studentId: true, status: true, classNumber: true },
      }),
    ]);
    const byStudent = new Map<string, { eventType: BusEvent; occurredAt: Date }[]>();
    for (const e of events) {
      const list = byStudent.get(e.studentId) ?? [];
      list.push({ eventType: e.eventType, occurredAt: e.occurredAt });
      byStudent.set(e.studentId, list);
    }
    const skipOf = new Map(skips.map((s) => [s.studentId, s]));
    // Absent today: the latest class mark of the day says absent.
    const latestMark = new Map<string, { status: string; classNumber: number }>();
    for (const m of marks) {
      const prev = latestMark.get(m.studentId);
      if (!prev || m.classNumber >= prev.classNumber) latestMark.set(m.studentId, m);
    }
    return riding
      .map((a): Rider => {
        const own = byStudent.get(a.student.id) ?? [];
        return {
          studentId: a.student.id,
          firstNameEn: a.student.firstNameEn,
          lastNameEn: a.student.lastNameEn,
          firstNameAr: a.student.firstNameAr,
          lastNameAr: a.student.lastNameAr,
          gradeEn: a.student.section?.grade.nameEn ?? null,
          gradeAr: a.student.section?.grade.nameAr ?? null,
          stop: stopOf(a),
          status: riderStatus(own),
          markedAt: own.length ? own[own.length - 1]!.occurredAt : null,
          notRiding: skipCovers(skipOf.get(a.student.id), trip.tripRound),
          absentToday: latestMark.get(a.student.id)?.status === 'ABSENT',
        };
      })
      .sort(
        (x, y) =>
          (x.stop?.sequence ?? 9_999) - (y.stop?.sequence ?? 9_999) ||
          x.firstNameEn.localeCompare(y.firstNameEn),
      );
  }

  /**
   * The places of the stops a trip's driver (or assistant) asks directions to, in the order
   * asked. Only stops of the trip's own route with a place on the map; others are left out.
   */
  tripRouteStops(
    employeeId: string,
    tripId: string,
    keys: string[],
  ): Promise<
    | {
        kind: 'ok';
        tenantId: string;
        busId: string;
        stops: { key: string; lat: number; lng: number }[];
      }
    | { kind: 'not_found' }
    | { kind: 'ended' }
  > {
    return this.run(async (tx) => {
      const access = await this.tripAccess(tx, employeeId, tripId);
      if (access.kind !== 'ok') return access;
      const scope = { tenantId: access.trip.tenantId, busId: access.trip.busId };
      if (!access.routeId) return { kind: 'ok', ...scope, stops: [] };
      const plan = await this.routePlan(tx, access.routeId, {
        busRound: access.busRound,
        tripRound: access.trip.tripRound,
      });
      const byKey = new Map(plan.stops.map((st) => [st.id, st]));
      const stops: { key: string; lat: number; lng: number }[] = [];
      for (const key of keys) {
        const st = byKey.get(key);
        if (st && st.lat !== null && st.lng !== null) stops.push({ key, lat: st.lat, lng: st.lng });
      }
      return { kind: 'ok', ...scope, stops };
    });
  }

  /**
   * Keeps the Driver app's newest road path on the open trip, so families can see the road to
   * their own stop without asking Amazon again. Nothing is kept on an ended trip.
   */
  saveRoadAhead(tripId: string, legs: { to: string; path: [number, number][] }[]): Promise<void> {
    return this.run(async (tx) => {
      await tx.busTrip.updateMany({
        where: { id: tripId, ...OPEN },
        data: { roadAhead: legs, roadAheadAt: new Date() },
      });
    });
  }

  /** The children of an open trip for its driver or assistant. */
  tripRiders(
    employeeId: string,
    tripId: string,
    day: string,
  ): Promise<TripRiders | { kind: 'not_found' } | { kind: 'ended' }> {
    return this.run(async (tx) => {
      const access = await this.tripAccess(tx, employeeId, tripId);
      if (access.kind !== 'ok') return access;
      return {
        trip: {
          id: access.trip.id,
          tripRound: access.trip.tripRound,
          busId: access.trip.busId,
          startedAt: access.trip.startedAt,
        },
        canMark: access.marker,
        riders: await this.riders(tx, access, day),
      };
    });
  }

  /**
   * Tick children on, off or not here. Each tap is stored once (the phone's `clientRef` makes a
   * resend harmless). Returns only the taps that were new, so parents are told once.
   */
  addMarks(
    employeeId: string,
    tripId: string,
    day: string,
    marks: { studentId: string; kind: MarkKind; at: Date; clientRef: string }[],
  ): Promise<MarkOutcome> {
    return this.runSerialized(`bus-marks:${tripId}`, async (tx, tenantId) => {
      const access = await this.tripAccess(tx, employeeId, tripId, { late: true });
      if (access.kind !== 'ok') return access;
      if (!access.marker) return { kind: 'not_marker' };
      let riders = await this.riders(tx, access, day);
      const byId = new Map(riders.map((r) => [r.studentId, r]));
      const created: { studentId: string; event: BusEvent; at: Date }[] = [];
      const skipped: string[] = [];
      for (const m of marks) {
        const replay = await tx.busAttendanceEvent.findUnique({
          where: { tenantId_clientRef: { tenantId, clientRef: m.clientRef } },
          select: { id: true },
        });
        if (replay) continue;
        // One child who is no longer on the list (moved route, left) never holds up the rest.
        const rider = byId.get(m.studentId);
        if (!rider) {
          skipped.push(m.studentId);
          continue;
        }
        // A tap that no longer fits (a second phone already moved the child on) is skipped, and a
        // child the parent said is not riding is never "not here" (security review L-1).
        if (!canMark(rider.status, m.kind) || (m.kind === 'not_here' && rider.notRiding)) {
          skipped.push(m.studentId);
          continue;
        }
        const event = markEvent(access.trip.tripRound, m.kind);
        // The phone's time, kept inside the trip (a wrong phone clock can't move it elsewhere).
        const now = access.endedAt?.getTime() ?? Date.now();
        const at = new Date(
          Math.min(now, Math.max(access.trip.startedAt.getTime(), m.at.getTime() || now)),
        );
        await tx.busAttendanceEvent.create({
          data: {
            tenantId,
            studentId: m.studentId,
            busId: access.trip.busId,
            tripId,
            eventType: event,
            method: 'MANUAL',
            occurredAt: at,
            clientRef: m.clientRef,
          },
        });
        rider.status = m.kind === 'not_here' ? 'not_here' : m.kind;
        created.push({ studentId: m.studentId, event, at });
      }
      if (created.length > 0) {
        await this.writeAudit(tx, tenantId, {
          action: 'bus.trip.marks',
          entityType: 'BusTrip',
          entityId: tripId,
          metadata: { count: created.length },
        });
        riders = await this.riders(tx, access, day);
      }
      return { kind: 'ok', created, skipped, busId: access.trip.busId, riders };
    });
  }

  /**
   * Undo a child's latest tap of one kind on this trip (a wrong tap). Got on can't be undone while
   * the child is marked off: undo the got off first.
   */
  undoMark(
    employeeId: string,
    tripId: string,
    day: string,
    studentId: string,
    kind: MarkKind,
  ): Promise<MarkOutcome> {
    return this.runSerialized(`bus-marks:${tripId}`, async (tx, tenantId) => {
      const access = await this.tripAccess(tx, employeeId, tripId, { late: true });
      if (access.kind !== 'ok') return access;
      if (!access.marker) return { kind: 'not_marker' };
      const own = await tx.busAttendanceEvent.findMany({
        where: { tripId, studentId },
        select: { id: true, eventType: true },
      });
      const kinds = new Set(own.map((e) => eventKind(e.eventType)));
      if (kind === 'on' && kinds.has('off')) return { kind: 'conflict' };
      const ids = own.filter((e) => eventKind(e.eventType) === kind).map((e) => e.id);
      if (ids.length > 0) {
        await tx.busAttendanceEvent.deleteMany({ where: { id: { in: ids } } });
        await this.writeAudit(tx, tenantId, {
          action: 'bus.trip.mark.undo',
          entityType: 'BusTrip',
          entityId: tripId,
          metadata: { studentId, kind },
        });
      }
      return {
        kind: 'ok',
        created: [],
        skipped: [],
        busId: access.trip.busId,
        riders: await this.riders(tx, access, day),
      };
    });
  }

  /** The parent accounts and names to tell about a child (active children, active parents). */
  familyOf(studentId: string) {
    return this.run(async (tx) => {
      const student = await tx.student.findFirst({
        where: { id: studentId, deletedAt: null, status: 'ACTIVE' },
        select: { firstNameEn: true, lastNameEn: true, firstNameAr: true, lastNameAr: true },
      });
      if (!student) return null;
      const links = await tx.parentStudent.findMany({
        where: { studentId, parent: { deletedAt: null, user: { status: 'ACTIVE' } } },
        select: { parent: { select: { userId: true } } },
      });
      return {
        nameEn: student.firstNameEn,
        nameAr: student.firstNameAr,
        parentUserIds: [
          ...new Set(links.map((l) => l.parent.userId).filter((id): id is string => Boolean(id))),
        ],
      };
    });
  }

  /** A child's bus events of the last 36 hours, oldest first (the service keeps today's). */
  recentEvents(studentId: string) {
    return this.run(async (tx) => {
      const [events, assignment] = await Promise.all([
        tx.busAttendanceEvent.findMany({
          where: { studentId, occurredAt: { gte: new Date(Date.now() - 36 * 3_600_000) } },
          orderBy: { occurredAt: 'asc' },
          take: 50,
          select: { eventType: true, occurredAt: true },
        }),
        tx.studentBusAssignment.findFirst({
          where: { studentId },
          select: { stop: { select: { name: true } } },
        }),
      ]);
      const stop = assignment?.stop?.name ?? null;
      return events.map((e) => ({
        eventType: e.eventType,
        occurredAt: e.occurredAt,
        // Got on in the morning and got off in the afternoon happen at the child's stop.
        stopName:
          e.eventType === 'ARRIVE_SCHOOL' ||
          e.eventType === 'BOARD_PM' ||
          e.eventType === 'NOT_HERE_PM'
            ? null
            : stop,
      }));
    });
  }

  /** Bus label and the child's stop, for the parent's message. */
  markContext(busId: string, studentId: string) {
    return this.run(async (tx) => {
      const [bus, school, assignment] = await Promise.all([
        tx.bus.findFirst({ where: { id: busId }, select: { plateNumber: true, label: true } }),
        tx.school.findFirst({ select: { nameEn: true } }),
        tx.studentBusAssignment.findFirst({
          where: { studentId },
          select: { stop: { select: { name: true } } },
        }),
      ]);
      return {
        bus: bus?.label || bus?.plateNumber || '',
        stop: assignment?.stop?.name ?? '',
        school: school?.nameEn ?? '',
      };
    });
  }

  // --- Not riding days (parents) ---------------------------------------------------------------

  /** A child's not-riding days from `from` on. */
  listSkips(studentId: string, from: Date) {
    return this.run((tx) =>
      tx.studentBusSkip.findMany({
        where: { studentId, date: { gte: from } },
        orderBy: { date: 'asc' },
        take: 60,
        select: { id: true, date: true, morning: true, afternoon: true, remind: true },
      }),
    );
  }

  /** Set (or replace) the not-riding day of a child for one date. */
  saveSkip(
    studentId: string,
    date: Date,
    data: { morning: boolean; afternoon: boolean; remind: boolean },
  ) {
    return this.run(async (tx, tenantId) => {
      const createdById = TenantContextStore.get()?.actorUserId ?? null;
      const skip = await tx.studentBusSkip.upsert({
        where: { tenantId_studentId_date: { tenantId, studentId, date } },
        create: { tenantId, studentId, date, ...data, createdById },
        update: { ...data, remindedAt: null },
        select: { id: true, date: true, morning: true, afternoon: true, remind: true },
      });
      await this.writeAudit(tx, tenantId, {
        action: 'bus.skip.save',
        entityType: 'StudentBusSkip',
        entityId: skip.id,
        metadata: { studentId, ...data },
      });
      return skip;
    });
  }

  /** Remove a not-riding day ("will ride after all"). False when it isn't this child's. */
  deleteSkip(studentId: string, id: string): Promise<boolean> {
    return this.run(async (tx, tenantId) => {
      const { count } = await tx.studentBusSkip.deleteMany({ where: { id, studentId } });
      if (count > 0) {
        await this.writeAudit(tx, tenantId, {
          action: 'bus.skip.delete',
          entityType: 'StudentBusSkip',
          entityId: id,
          metadata: { studentId },
        });
      }
      return count > 0;
    });
  }

  /** Not-riding days of `date` still waiting for their reminder, with what sets its time. */
  pendingReminders(date: Date) {
    return this.run((tx) =>
      tx.studentBusSkip.findMany({
        where: {
          date,
          remind: true,
          remindedAt: null,
          OR: [{ morning: true }, { afternoon: true }],
        },
        take: 500,
        select: {
          id: true,
          studentId: true,
          morning: true,
          afternoon: true,
          student: {
            select: {
              busAssignments: {
                take: 1,
                select: {
                  tripRound: true,
                  stop: { select: { pickupTime: true } },
                  route: { select: { morningTime: true, round1Time: true, round2Time: true } },
                },
              },
            },
          },
        },
      }),
    );
  }

  /** Claim a reminder so it goes out once (several API copies may check at the same time). */
  claimReminder(id: string): Promise<boolean> {
    return this.run(async (tx) => {
      const { count } = await tx.studentBusSkip.updateMany({
        where: { id, remindedAt: null },
        data: { remindedAt: new Date() },
      });
      return count === 1;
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
          stop: { select: { id: true, name: true, lat: true, lng: true, pickupTime: true } },
        },
      });
      if (!assignment) return null;
      // With no shared stop the bus comes to the home (once the office saved or confirmed it).
      const home = assignment.stop
        ? null
        : await tx.studentHomeLocation.findFirst({
            where: { studentId, confirmedAt: { not: null } },
            select: { lat: true, lng: true },
          });
      const buses = await tx.bus.findMany({
        where: { routeId: assignment.route.id, deletedAt: null },
        orderBy: { plateNumber: 'asc' },
        select: {
          id: true,
          plateNumber: true,
          label: true,
          tripRound: true,
          trips: { where: OPEN, select: TRIP_FAMILY_SELECT, take: 1 },
        },
      });
      return { assignment, home, buses };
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
        // The road path ran through the children's stops: it goes with the trip.
        roadAhead: Prisma.DbNull,
        roadAheadAt: null,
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
