import { Injectable } from '@nestjs/common';
import type { Bus, BusRoute, BusStop, Prisma, StudentBusAssignment } from '@prisma/client';
import { Permission } from '@school/domain';
import { TenantRepository } from '../../common/tenant.repository';

/** Driver (Employee) fields surfaced with each bus so the UI can show name + phone. */
const BUS_DRIVER_INCLUDE = {
  driver: { select: { id: true, firstNameEn: true, lastNameEn: true, personalPhone: true } },
  assistant: { select: { id: true, firstNameEn: true, lastNameEn: true } },
} satisfies Prisma.BusInclude;

export type BusWithDriver = Prisma.BusGetPayload<{ include: typeof BUS_DRIVER_INCLUDE }>;

@Injectable()
export class BusRepository extends TenantRepository {
  createRoute(data: Omit<Prisma.BusRouteUncheckedCreateInput, 'tenantId'>): Promise<BusRoute> {
    return this.run((tx, tenantId) => tx.busRoute.create({ data: { ...data, tenantId } }));
  }

  updateRoute(id: string, data: Prisma.BusRouteUpdateInput): Promise<BusRoute> {
    return this.run((tx) => tx.busRoute.update({ where: { id }, data }));
  }

  findRoute(id: string): Promise<BusRoute | null> {
    return this.run((tx) => tx.busRoute.findFirst({ where: { id, deletedAt: null } }));
  }

  listRoutes(academicYearId?: string): Promise<BusRoute[]> {
    return this.run((tx) =>
      tx.busRoute.findMany({
        where: { deletedAt: null, ...(academicYearId ? { academicYearId } : {}) },
        orderBy: { name: 'asc' },
      }),
    );
  }

  // The saved bus comes back with its driver and assistant, so the office list shows them.
  createBus(data: Omit<Prisma.BusUncheckedCreateInput, 'tenantId'>): Promise<BusWithDriver> {
    return this.run((tx, tenantId) =>
      tx.bus.create({ data: { ...data, tenantId }, include: BUS_DRIVER_INCLUDE }),
    );
  }

  updateBus(id: string, data: Prisma.BusUpdateInput): Promise<BusWithDriver> {
    return this.run((tx) => tx.bus.update({ where: { id }, data, include: BUS_DRIVER_INCLUDE }));
  }

  listBuses(): Promise<BusWithDriver[]> {
    return this.run((tx) =>
      tx.bus.findMany({
        where: { deletedAt: null },
        include: BUS_DRIVER_INCLUDE,
        orderBy: { plateNumber: 'asc' },
      }),
    );
  }

  findBus(id: string): Promise<Bus | null> {
    return this.run((tx) => tx.bus.findFirst({ where: { id, deletedAt: null } }));
  }

  /** True when `employeeId` is an Employee holding a (non-deleted) driver profile. */
  isDriver(employeeId: string): Promise<boolean> {
    return this.run(
      async (tx) =>
        (await tx.employee.findFirst({
          where: { id: employeeId, deletedAt: null, driverProfile: { deletedAt: null } },
          select: { id: true },
        })) !== null,
    );
  }

  /** An active staff member who can sign in (to use the Driver app as a bus assistant). */
  /** Staff with a login whose role lets them use the Driver app (the bus assistant role). */
  canUseDriverApp(employeeId: string): Promise<boolean> {
    return this.run(
      async (tx) =>
        (await tx.employee.findFirst({
          where: {
            id: employeeId,
            deletedAt: null,
            user: {
              userRoles: {
                some: {
                  role: {
                    rolePermissions: { some: { permission: { key: Permission.BUS_DRIVE } } },
                  },
                },
              },
            },
          },
          select: { id: true },
        })) !== null,
    );
  }

  updateLocation(id: string, lat: number, lng: number): Promise<Bus> {
    return this.run((tx) =>
      tx.bus.update({
        where: { id },
        data: { lastLat: lat, lastLng: lng, lastSeenAt: new Date() },
      }),
    );
  }

  createStop(data: Omit<Prisma.BusStopUncheckedCreateInput, 'tenantId'>): Promise<BusStop> {
    return this.run((tx, tenantId) => tx.busStop.create({ data: { ...data, tenantId } }));
  }

  /** Puts a stop on the map. Null when the stop is not in this tenant. */
  setStopLocation(id: string, lat: number, lng: number): Promise<BusStop | null> {
    return this.run(async (tx) => {
      const stop = await tx.busStop.findFirst({ where: { id }, select: { id: true } });
      if (!stop) return null;
      return tx.busStop.update({ where: { id }, data: { lat, lng } });
    });
  }

  /**
   * Removes a stop. Its children stay on the route with no stop (picked up at home when the
   * office saved their home). False when the stop is not in this tenant.
   */
  deleteStop(id: string): Promise<boolean> {
    return this.run(async (tx, tenantId) => {
      const stop = await tx.busStop.findFirst({
        where: { id },
        select: { id: true, routeId: true },
      });
      if (!stop) return false;
      await tx.busStop.delete({ where: { id } });
      await this.writeAudit(tx, tenantId, {
        action: 'bus.stop.delete',
        entityType: 'BusStop',
        entityId: id,
        metadata: { routeId: stop.routeId },
      });
      return true;
    });
  }

  listStops(routeId: string): Promise<BusStop[]> {
    return this.run((tx) =>
      tx.busStop.findMany({ where: { routeId }, orderBy: { sequence: 'asc' } }),
    );
  }

  /** Whether another stop on the same route already uses this pickup time. */
  pickupTimeTaken(routeId: string, pickupTime: string): Promise<boolean> {
    return this.run(
      async (tx) => (await tx.busStop.findFirst({ where: { routeId, pickupTime } })) !== null,
    );
  }

  /** Whether the stop exists and belongs to the given route. */
  stopBelongsToRoute(stopId: string, routeId: string): Promise<boolean> {
    return this.run(
      async (tx) => (await tx.busStop.findFirst({ where: { id: stopId, routeId } })) !== null,
    );
  }

  routeExists(routeId: string): Promise<boolean> {
    return this.run(
      async (tx) =>
        (await tx.busRoute.findFirst({ where: { id: routeId, deletedAt: null } })) !== null,
    );
  }

  assign(data: {
    studentId: string;
    routeId: string;
    stopId: string | null;
    tripRound: number | null;
  }): Promise<StudentBusAssignment> {
    return this.run(async (tx, tenantId) => {
      // One assignment per student: reassigning moves them (route + stop + trip) rather than adding a row.
      const existing = await tx.studentBusAssignment.findFirst({
        where: { studentId: data.studentId },
      });
      if (existing) {
        return tx.studentBusAssignment.update({
          where: { id: existing.id },
          data: { routeId: data.routeId, stopId: data.stopId, tripRound: data.tripRound },
        });
      }
      return tx.studentBusAssignment.create({ data: { ...data, tenantId } });
    });
  }

  findAssignment(id: string): Promise<StudentBusAssignment | null> {
    return this.run((tx) => tx.studentBusAssignment.findFirst({ where: { id } }));
  }

  deleteAssignment(id: string): Promise<StudentBusAssignment> {
    return this.run((tx) => tx.studentBusAssignment.delete({ where: { id } }));
  }

  listAssignments(routeId?: string): Promise<StudentBusAssignment[]> {
    return this.run((tx) =>
      tx.studentBusAssignment.findMany({
        where: { ...(routeId ? { routeId } : {}) },
        orderBy: { createdAt: 'desc' },
      }),
    );
  }

  /** A student's current route + trip + the bus serving it (for the student profile). */
  studentTransport(studentId: string): Promise<{
    routeName: string;
    tripRound: number | null;
    busNumber: string | null;
    busPlate: string | null;
  } | null> {
    return this.run(async (tx) => {
      const a = await tx.studentBusAssignment.findFirst({
        where: { studentId },
        include: { route: { select: { id: true, name: true } } },
      });
      if (!a?.route) return null;
      const bus = await tx.bus.findFirst({
        where: { routeId: a.route.id, deletedAt: null },
        select: { plateNumber: true, label: true },
      });
      return {
        routeName: a.route.name,
        tripRound: a.tripRound,
        busNumber: bus?.label ?? null,
        busPlate: bus?.plateNumber ?? null,
      };
    });
  }
}
