import { Injectable } from '@nestjs/common';
import type { BusTrip, BusTripEndReason, Prisma } from '@prisma/client';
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

const PERSON_NAME = {
  firstNameEn: true,
  lastNameEn: true,
  firstNameAr: true,
  lastNameAr: true,
} satisfies Prisma.EmployeeSelect;

/** One child on a trip's list, as the Driver app shows it. */
export interface Rider {
  studentId: string;
  firstNameEn: string;
  lastNameEn: string;
  firstNameAr: string;
  lastNameAr: string;
  gradeEn: string | null;
  gradeAr: string | null;
  stop: { id: string; name: string; sequence: number; pickupTime: string | null } | null;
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
      return tx.bus.findMany({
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
    });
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
        stop: { select: { id: true, name: true, sequence: true, pickupTime: true } },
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
          stop: a.stop,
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
