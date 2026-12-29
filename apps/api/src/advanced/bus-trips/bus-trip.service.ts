import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PresenceService } from '../../presence/presence.service';
import { NotificationEventBus } from '../../communication/engine/notification-event-bus';
import { NotificationEventType } from '../../communication/engine/notification-events';
import { ParentScopeService } from '../../parent-portal/common/parent-scope.service';
import { StudentScopeService } from '../../student-portal/common/student-scope.service';
import { BusTripRepository, dayDate, type LiveTrip, type MarkOutcome } from './bus-trip.repository';
import {
  LIVE_FRESH_MS,
  reminderMinute,
  schoolClock,
  servesRound,
  type BusEvent,
} from './bus-trip.logic';
import type {
  SaveSkipDto,
  StartTripDto,
  TripMarksDto,
  TripPointsDto,
  TripRouteDto,
  UndoMarkDto,
} from './bus-trip.dto';
import { BusDirections, MAX_ROUTE_STOPS } from './bus-directions';

/**
 * Parents are told when the driver (or assistant) taps "not here". Owner's call, still open on
 * 26 Dec 2026: set to false to stop these alerts (the marks are still kept).
 */
export const NOT_HERE_ALERTS = true;

/** The parent message for each stored bus event. */
const EVENT_NOTICE: Record<BusEvent, string | null> = {
  BOARD_AM: NotificationEventType.BusBoarded,
  BOARD_PM: NotificationEventType.BusBoarded,
  ARRIVE_SCHOOL: NotificationEventType.BusArrivedSchool,
  ARRIVE_HOME: NotificationEventType.BusDroppedHome,
  NOT_HERE_AM: NOT_HERE_ALERTS ? NotificationEventType.BusNotHere : null,
  NOT_HERE_PM: NOT_HERE_ALERTS ? NotificationEventType.BusNotHere : null,
};

function hhmm(timeZone: string, at: Date): string {
  const m = schoolClock(timeZone, at).minute;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** A live position as the apps show it. */
function live(trip: LiveTrip | undefined, now: Date) {
  if (!trip) return null;
  return {
    tripId: trip.id,
    tripRound: trip.tripRound,
    startedAt: trip.startedAt,
    position:
      trip.lastLat !== null && trip.lastLng !== null && trip.lastAt
        ? {
            lat: trip.lastLat,
            lng: trip.lastLng,
            heading: trip.lastHeading,
            at: trip.lastAt,
            fresh: now.getTime() - trip.lastAt.getTime() < LIVE_FRESH_MS,
          }
        : null,
  };
}

const MAX_RANGE_MS = 31 * 86_400_000;

@Injectable()
export class BusTripService {
  constructor(
    private readonly repo: BusTripRepository,
    private readonly parents: ParentScopeService,
    private readonly students: StudentScopeService,
    private readonly bus: NotificationEventBus,
    private readonly presence: PresenceService,
    private readonly directions: BusDirections,
  ) {}

  private readonly logger = new Logger(BusTripService.name);

  // --- Driver ---------------------------------------------------------------------------------

  private async requireDriver() {
    const me = await this.repo.myEmployee();
    if (!me) throw new ForbiddenException('No staff record is linked to your account');
    return me;
  }

  /** The driver's home screen: who they are, their bus(es), route, stops and open trip. */
  async driverHome() {
    const me = await this.requireDriver();
    const buses = await this.repo.driverBuses(me.id);
    const now = new Date();
    return {
      driver: {
        firstNameEn: me.firstNameEn,
        lastNameEn: me.lastNameEn,
        firstNameAr: me.firstNameAr,
        lastNameAr: me.lastNameAr,
      },
      buses: buses.map((bus) => {
        const open = bus.trips[0];
        const role = bus.driverId === me.id ? 'driver' : 'assistant';
        return {
          id: bus.id,
          plateNumber: bus.plateNumber,
          label: bus.label,
          tripRound: bus.tripRound,
          route: bus.route,
          // driver: this person drives the bus · assistant: they tick the children on it.
          role,
          // Who ticks the children on this bus: the assistant when it has one.
          marker: bus.assistantId ? 'assistant' : 'driver',
          driver: bus.driver,
          assistant: bus.assistant,
          // A driver sees only their own open trip (another driver's shows as busy, without its
          // position). The assistant follows whoever drives.
          trip:
            role === 'assistant'
              ? live(open, now)
              : open && open.driverId === me.id
                ? live(open, now)
                : null,
          busyWithOtherDriver: role === 'driver' && Boolean(open && open.driverId !== me.id),
        };
      }),
    };
  }

  // --- The student list (driver or bus assistant) ----------------------------------------------

  private async today(): Promise<{ day: string; timeZone: string }> {
    const timeZone = await this.repo.schoolTimezone();
    return { day: schoolClock(timeZone, new Date()).day, timeZone };
  }

  /** The children of my open trip, with where each one is. */
  async tripRiders(tripId: string) {
    const me = await this.requireDriver();
    const { day } = await this.today();
    const out = await this.repo.tripRiders(me.id, tripId, day);
    if ('kind' in out) {
      if (out.kind === 'ended') throw new ConflictException('This trip has ended');
      throw new NotFoundException('Trip not found');
    }
    return out;
  }

  private markResult(outcome: MarkOutcome) {
    switch (outcome.kind) {
      case 'not_found':
        throw new NotFoundException('Trip not found');
      case 'ended':
        throw new ConflictException('This trip has ended');
      case 'not_marker':
        throw new ForbiddenException('The bus assistant ticks the children on this bus');
      case 'conflict':
        throw new ConflictException('Undo got off first');
      default:
        return outcome;
    }
  }

  /** Tick children on, off or not here; their parents are told once per new tap. */
  async addMarks(tripId: string, dto: TripMarksDto) {
    const me = await this.requireDriver();
    const { day, timeZone } = await this.today();
    const outcome = this.markResult(
      await this.repo.addMarks(
        me.id,
        tripId,
        day,
        dto.marks.map((m) => ({
          studentId: m.studentId,
          kind: m.kind,
          at: new Date(m.at),
          clientRef: m.clientRef,
        })),
      ),
    );
    for (const c of outcome.created) {
      if (c.event === 'ARRIVE_SCHOOL') await this.arrived(c.studentId, c.at);
      await this.tellParents(c, outcome.busId, timeZone);
    }
    for (const studentId of outcome.nowNext) await this.tellNextDropOff(studentId, outcome.busId);
    return { riders: outcome.riders, saved: outcome.created.length, skipped: outcome.skipped };
  }

  async undoMark(tripId: string, dto: UndoMarkDto) {
    const me = await this.requireDriver();
    const { day } = await this.today();
    const outcome = this.markResult(
      await this.repo.undoMark(me.id, tripId, day, dto.studentId, dto.kind),
    );
    return { riders: outcome.riders };
  }

  /** At school by bus: the school's attendance source may mark the child present. */
  private async arrived(studentId: string, at: Date): Promise<void> {
    try {
      await this.presence.busArrivedAtSchool(studentId, at);
    } catch (err) {
      this.logger.warn(`Arrival mark for ${studentId} failed: ${(err as Error).message}`);
    }
  }

  /** One short message to the child's parents. A failed delivery never undoes the tap. */
  private async tellParents(
    created: { studentId: string; event: BusEvent; at: Date },
    busId: string | null,
    timeZone: string,
  ): Promise<void> {
    const type = EVENT_NOTICE[created.event];
    if (!type) return;
    try {
      const family = await this.repo.familyOf(created.studentId);
      if (!family || family.parentUserIds.length === 0) return;
      const ctx = busId
        ? await this.repo.markContext(busId, created.studentId)
        : { bus: '', stop: '', school: '' };
      // Afternoon boarding (or not) happens at school, not at the child's stop.
      const atSchool = created.event === 'BOARD_PM' || created.event === 'NOT_HERE_PM';
      await this.bus.emit({
        type,
        recipients: { userIds: family.parentUserIds },
        context: {
          StudentName: family.nameEn,
          StudentNameAr: family.nameAr,
          Bus: ctx.bus,
          Stop: atSchool ? ctx.school : ctx.stop,
          Time: hhmm(timeZone, created.at),
        },
        data: { studentId: created.studentId, event: created.event },
      });
    } catch (err) {
      this.logger.warn(`Bus notice for ${created.studentId} failed: ${(err as Error).message}`);
    }
  }

  /**
   * The child's stop is the bus's next drop-off (afternoon): their parents are told once, so they
   * can watch the bus on the map and meet it (owner, 29 Dec 2026). A failure never undoes a tap.
   */
  private async tellNextDropOff(studentId: string, busId: string): Promise<void> {
    try {
      const family = await this.repo.familyOf(studentId);
      if (!family || family.parentUserIds.length === 0) return;
      const ctx = await this.repo.markContext(busId, studentId);
      await this.bus.emit({
        type: NotificationEventType.BusNextDropOff,
        recipients: { userIds: family.parentUserIds },
        context: {
          StudentName: family.nameEn,
          StudentNameAr: family.nameAr,
          Bus: ctx.bus,
          Stop: ctx.stop || 'your stop',
          StopAr: ctx.stop || 'محطتكم',
        },
        data: { route: `/bus?child=${studentId}`, studentId, event: 'NEXT_DROP_OFF' },
      });
    } catch (err) {
      this.logger.warn(`Next drop-off notice for ${studentId} failed: ${(err as Error).message}`);
    }
  }

  // --- Not riding days (parents) ---------------------------------------------------------------

  async listSkips(studentId: string) {
    await this.parents.assertChildAccess(studentId);
    const { day } = await this.today();
    return this.repo.listSkips(studentId, dayDate(day));
  }

  async saveSkip(dto: SaveSkipDto) {
    await this.parents.assertChildAccess(dto.studentId);
    if (!dto.morning && !dto.afternoon) {
      throw new BadRequestException('Choose the morning, the afternoon, or both');
    }
    const { day } = await this.today();
    const date = dayDate(dto.date);
    if (Number.isNaN(date.getTime()) || dto.date < day) {
      throw new BadRequestException('Choose today or a later day');
    }
    if (date.getTime() - dayDate(day).getTime() > 60 * 86_400_000) {
      throw new BadRequestException('Choose a day in the next two months');
    }
    return this.repo.saveSkip(dto.studentId, date, {
      morning: dto.morning,
      afternoon: dto.afternoon,
      remind: dto.remind ?? true,
    });
  }

  async deleteSkip(studentId: string, id: string) {
    await this.parents.assertChildAccess(studentId);
    if (!(await this.repo.deleteSkip(studentId, id))) {
      throw new NotFoundException('Not found');
    }
    return { deleted: true };
  }

  /**
   * Send this school's not-riding reminders that are due now (the worker calls it once a minute
   * per school). Returns how many went out.
   */
  async sendDueReminders(now = new Date()): Promise<number> {
    const timeZone = await this.repo.schoolTimezone();
    const clock = schoolClock(timeZone, now);
    const pending = await this.repo.pendingReminders(dayDate(clock.day));
    let sent = 0;
    for (const skip of pending) {
      const a = skip.student.busAssignments[0];
      const due = reminderMinute({
        morning: skip.morning,
        afternoon: skip.afternoon,
        stopTime: a?.stop?.pickupTime ?? null,
        morningTime: a?.route.morningTime ?? null,
        round1Time: a?.route.round1Time ?? null,
        round2Time: a?.route.round2Time ?? null,
        studentRound: a?.tripRound ?? null,
      });
      if (clock.minute < due) continue;
      if (!(await this.repo.claimReminder(skip.id))) continue;
      try {
        const family = await this.repo.familyOf(skip.studentId);
        if (!family || family.parentUserIds.length === 0) continue;
        const both = skip.morning && skip.afternoon;
        await this.bus.emit({
          type: NotificationEventType.BusNotRidingReminder,
          recipients: { userIds: family.parentUserIds },
          context: {
            StudentName: family.nameEn,
            StudentNameAr: family.nameAr,
            When: both ? 'today' : skip.morning ? 'this morning' : 'this afternoon',
            WhenAr: both ? 'اليوم' : skip.morning ? 'هذا الصباح' : 'بعد الظهر',
          },
          data: { studentId: skip.studentId, skipId: skip.id },
        });
        sent += 1;
      } catch (err) {
        this.logger.warn(`Not-riding reminder ${skip.id} failed: ${(err as Error).message}`);
      }
    }
    return sent;
  }

  async startTrip(dto: StartTripDto) {
    const me = await this.requireDriver();
    const outcome = await this.repo.startTrip(me.id, dto.busId, dto.tripRound ?? null);
    switch (outcome.kind) {
      case 'not_your_bus':
        throw new ForbiddenException('This bus is not assigned to you');
      case 'busy':
        throw new ConflictException('Another driver is already on a trip with this bus');
      case 'wrong_round':
        throw new BadRequestException('This bus does not run that afternoon trip');
      default:
        return {
          id: outcome.trip.id,
          startedAt: outcome.trip.startedAt,
          resumed: outcome.kind === 'resumed',
        };
    }
  }

  async addPoints(tripId: string, dto: TripPointsDto) {
    const me = await this.requireDriver();
    const outcome = await this.repo.addPoints(
      me.id,
      tripId,
      dto.points.map((p) => ({
        lat: p.lat,
        lng: p.lng,
        recordedAt: new Date(p.at),
        accuracy: p.accuracy ?? null,
        speed: p.speed ?? null,
        heading: p.heading ?? null,
      })),
    );
    if (outcome.kind === 'not_found') throw new NotFoundException('Trip not found');
    // 409 tells the phone to stop sharing: the trip ended (by the office, or automatically).
    if (outcome.kind === 'ended') throw new ConflictException('This trip has ended');
    return { accepted: outcome.accepted };
  }

  /**
   * The road path from where the bus is to the stops still ahead (Driver app directions, drawn
   * on Munaxa's own map). `route` null: directions are off, or no path could be worked out.
   */
  async tripRoute(tripId: string, dto: TripRouteDto) {
    const me = await this.requireDriver();
    const found = await this.repo.tripRouteStops(
      me.id,
      tripId,
      dto.stops.slice(0, MAX_ROUTE_STOPS),
    );
    if (found.kind === 'not_found') throw new NotFoundException('Trip not found');
    if (found.kind === 'ended') throw new ConflictException('This trip has ended');
    if (!this.directions.available || found.stops.length === 0) return { route: null };
    const allowed = await this.directions.allow({ tenantId: found.tenantId, busId: found.busId });
    if (allowed !== 'ok') {
      return { route: null, retryLater: allowed === 'too_soon' };
    }
    return { route: await this.directions.route({ lat: dto.lat, lng: dto.lng }, found.stops) };
  }

  async endMyTrip(tripId: string) {
    const me = await this.requireDriver();
    const outcome = await this.repo.endTrip(tripId, me.id);
    if (outcome.kind === 'not_found') throw new NotFoundException('Trip not found');
    return {
      id: outcome.trip.id,
      endedAt: outcome.trip.endedAt,
      endReason: outcome.trip.endReason,
    };
  }

  // --- Families -------------------------------------------------------------------------------

  /** A parent's view of one of their own children's bus. */
  async parentView(studentId: string) {
    await this.parents.assertChildAccess(studentId);
    const view = await this.familyView(studentId);
    if (!view.assigned) return view;
    const { day, timeZone } = await this.today();
    const events = await this.repo.recentEvents(studentId);
    return {
      ...view,
      // The child's bus day so far, as the driver or assistant ticked it.
      today: events
        .filter((e) => schoolClock(timeZone, e.occurredAt).day === day)
        .map((e) => ({ event: e.eventType, at: e.occurredAt, stop: e.stopName })),
    };
  }

  /** A student's view of their own bus. */
  async studentView() {
    const studentId = await this.students.requireStudentId();
    return this.familyView(studentId);
  }

  private async familyView(studentId: string) {
    const found = await this.repo.studentBus(studentId);
    if (!found) return { assigned: false as const };
    const { assignment, home, buses } = found;
    const round = assignment.tripRound;
    const now = new Date();
    return {
      assigned: true as const,
      route: {
        name: assignment.route.name,
        morningTime: assignment.route.morningTime,
        round1Time: assignment.route.round1Time,
        round2Time: assignment.route.round2Time,
      },
      tripRound: round,
      stop: assignment.stop
        ? { ...assignment.stop, home: false }
        : home
          ? { name: '', lat: home.lat, lng: home.lng, pickupTime: null, home: true }
          : null,
      buses: buses
        .filter((bus) => servesRound(round, bus.tripRound, null))
        .map((bus) => {
          const open = bus.trips[0];
          // Only a trip this child rides shows a position: never the other round's trip.
          const visible =
            open && servesRound(round, bus.tripRound, open.tripRound) ? open : undefined;
          return {
            plateNumber: bus.plateNumber,
            label: bus.label,
            trip: live(visible, now),
          };
        }),
    };
  }

  // --- Office ---------------------------------------------------------------------------------

  async liveBuses() {
    const buses = await this.repo.liveBuses();
    const now = new Date();
    return buses.map((bus) => ({
      id: bus.id,
      plateNumber: bus.plateNumber,
      label: bus.label,
      tripRound: bus.tripRound,
      route: bus.route,
      driver: bus.driver,
      trip: live(bus.trips[0], now),
    }));
  }

  listTrips(fromIso?: string, toIso?: string, busId?: string) {
    const to = toIso ? new Date(toIso) : new Date();
    const from = fromIso ? new Date(fromIso) : new Date(to.getTime() - 86_400_000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) {
      throw new BadRequestException('Choose a valid date range');
    }
    if (to.getTime() - from.getTime() > MAX_RANGE_MS) {
      throw new BadRequestException('Choose at most 31 days');
    }
    return this.repo.listTrips(from, to, busId);
  }

  async tripPoints(tripId: string) {
    const points = await this.repo.tripPoints(tripId);
    if (!points) throw new NotFoundException('Trip not found');
    return points;
  }

  async endTripByOffice(tripId: string) {
    const outcome = await this.repo.endTrip(tripId, null);
    if (outcome.kind === 'not_found') throw new NotFoundException('Trip not found');
    return {
      id: outcome.trip.id,
      endedAt: outcome.trip.endedAt,
      endReason: outcome.trip.endReason,
    };
  }
}
