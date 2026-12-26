import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ParentScopeService } from '../../parent-portal/common/parent-scope.service';
import { StudentScopeService } from '../../student-portal/common/student-scope.service';
import { BusTripRepository, type LiveTrip } from './bus-trip.repository';
import { LIVE_FRESH_MS, servesRound } from './bus-trip.logic';
import type { StartTripDto, TripPointsDto } from './bus-trip.dto';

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
  ) {}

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
        return {
          id: bus.id,
          plateNumber: bus.plateNumber,
          label: bus.label,
          tripRound: bus.tripRound,
          route: bus.route,
          // Another driver's open trip on this bus shows as busy, without its position.
          trip: open && open.driverId === me.id ? live(open, now) : null,
          busyWithOtherDriver: Boolean(open && open.driverId !== me.id),
        };
      }),
    };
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
    return this.familyView(studentId);
  }

  /** A student's view of their own bus. */
  async studentView() {
    const studentId = await this.students.requireStudentId();
    return this.familyView(studentId);
  }

  private async familyView(studentId: string) {
    const found = await this.repo.studentBus(studentId);
    if (!found) return { assigned: false as const };
    const { assignment, buses } = found;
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
      stop: assignment.stop,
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
