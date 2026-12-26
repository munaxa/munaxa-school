/**
 * End-to-end tests for live bus trips (the Munaxa Driver app) against a real PostgreSQL with RLS:
 * only the assigned driver starts a trip and sends positions, positions are accepted only during an
 * open trip, a parent sees only their own child's bus (and only the round the child rides), and the
 * office sees every bus. Rules: docs/security/bus-tracking.md.
 */
import { Test } from '@nestjs/testing';
import { ValidationPipe, VersioningType, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { PasswordService } from '../src/auth/services/password.service';
import { RbacService } from '../src/auth/services/rbac.service';
import { withPlatform } from '../src/prisma/tenant.helpers';
import { SubscriptionService } from '../src/subscription/subscription.service';
import { RoleKey } from '@school/domain';

const TENANT = 'b0b0b0b0-7777-4777-8777-b0b0b0b0b0b0';
const OTHER_TENANT = 'b1b1b1b1-7777-4777-8777-b1b1b1b1b1b1';
const PASSWORD = 'Sup3rSecret!';

describe('Live bus trips (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const tokens: Record<string, string> = {};
  let busId: string; // driver1's bus, round 1
  let otherBusId: string; // driver2's bus, same route, round 2
  let childOnBus: string; // parent1's child: route, round 1
  let childRound2: string; // parent1's child: same route, round 2
  let strangerChild: string; // parent2's child: no bus
  let tripId: string;
  let stopId: string; // the route's stop (Gate 3)
  let subscriptions: SubscriptionService;

  const auth = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const http = () => request(app.getHttpServer());
  const now = () => Date.now();
  const point = (secondsAgo: number, lat = 31.95, lng = 35.91) => ({
    lat,
    lng,
    at: new Date(now() - secondsAgo * 1000).toISOString(),
    accuracy: 10,
  });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    prisma = moduleRef.get(PrismaService);
    subscriptions = moduleRef.get(SubscriptionService);
    const passwords = moduleRef.get(PasswordService);
    const rbac = moduleRef.get(RbacService);
    const hash = await passwords.hash(PASSWORD);

    await withPlatform(prisma, async (tx) => {
      await tx.tenant.deleteMany({ where: { id: { in: [TENANT, OTHER_TENANT] } } });
      await tx.tenant.create({
        data: { id: TENANT, name: 'bus', slug: 'bus-trips', status: 'ACTIVE' },
      });
      await tx.tenant.create({
        data: { id: OTHER_TENANT, name: 'bus2', slug: 'bus-trips-2', status: 'ACTIVE' },
      });
      await rbac.provisionTenantRoles(tx, TENANT);
      await rbac.provisionTenantRoles(tx, OTHER_TENANT);

      const mkUser = async (tenantId: string, email: string, role: RoleKey) => {
        const u = await tx.user.create({
          data: {
            tenantId,
            email,
            status: 'ACTIVE',
            passwordHash: hash,
            mustChangePassword: false,
          },
        });
        await rbac.assignRole(tx, tenantId, u.id, role);
        return u;
      };
      const mkDriver = async (tenantId: string, email: string, name: string) => {
        const u = await mkUser(tenantId, email, RoleKey.BusDriver);
        const e = await tx.employee.create({
          data: {
            tenantId,
            userId: u.id,
            firstNameEn: name,
            lastNameEn: 'Driver',
            firstNameAr: 'سائق',
            lastNameAr: 'الحافلة',
            jobTitle: 'Driver',
          },
        });
        await tx.driverProfile.create({ data: { tenantId, employeeId: e.id } });
        return e;
      };
      const mkParent = async (email: string) => {
        const u = await mkUser(TENANT, email, RoleKey.Parent);
        return tx.parent.create({
          data: {
            tenantId: TENANT,
            userId: u.id,
            firstNameEn: 'Parent',
            lastNameEn: email,
            firstNameAr: 'ولي',
            lastNameAr: 'الأمر',
          },
        });
      };
      const mkStudent = (n: number) =>
        tx.student.create({
          data: {
            tenantId: TENANT,
            firstNameEn: `Kid${n}`,
            lastNameEn: 'Bus',
            firstNameAr: 'طفل',
            lastNameAr: 'الحافلة',
            qrCode: `bus-trips-qr-${n}`,
          },
        });

      await mkUser(TENANT, 'admin@bus.example', RoleKey.SchoolAdmin);
      await mkUser(TENANT, 'teacher@bus.example', RoleKey.Teacher);
      const driver1 = await mkDriver(TENANT, 'd1@bus.example', 'Khaled');
      const driver2 = await mkDriver(TENANT, 'd2@bus.example', 'Omar');
      await mkDriver(OTHER_TENANT, 'd3@bus.example', 'Sami');
      const parent1 = await mkParent('p1@bus.example');
      const parent2 = await mkParent('p2@bus.example');

      const route = await tx.busRoute.create({ data: { tenantId: TENANT, name: 'North' } });
      const stop = await tx.busStop.create({
        data: { tenantId: TENANT, routeId: route.id, name: 'Gate 3', lat: 31.96, lng: 35.92 },
      });
      stopId = stop.id;
      busId = (
        await tx.bus.create({
          data: {
            tenantId: TENANT,
            routeId: route.id,
            plateNumber: 'B-1',
            tripRound: 1,
            driverId: driver1.id,
          },
        })
      ).id;
      otherBusId = (
        await tx.bus.create({
          data: {
            tenantId: TENANT,
            routeId: route.id,
            plateNumber: 'B-2',
            tripRound: 2,
            driverId: driver2.id,
          },
        })
      ).id;

      const [s1, s2, s3] = [await mkStudent(1), await mkStudent(2), await mkStudent(3)];
      childOnBus = s1.id;
      childRound2 = s2.id;
      strangerChild = s3.id;
      await tx.parentStudent.createMany({
        data: [
          {
            tenantId: TENANT,
            parentId: parent1.id,
            studentId: s1.id,
            relation: 'FATHER',
            isPrimary: true,
          },
          { tenantId: TENANT, parentId: parent1.id, studentId: s2.id, relation: 'FATHER' },
          {
            tenantId: TENANT,
            parentId: parent2.id,
            studentId: s3.id,
            relation: 'MOTHER',
            isPrimary: true,
          },
        ],
      });
      await tx.studentBusAssignment.createMany({
        data: [
          { tenantId: TENANT, studentId: s1.id, routeId: route.id, stopId: stop.id, tripRound: 1 },
          { tenantId: TENANT, studentId: s2.id, routeId: route.id, stopId: stop.id, tripRound: 2 },
        ],
      });
      await tx.featureFlag.createMany({
        data: [
          { tenantId: TENANT, key: 'bus_tracking', enabled: true },
          { tenantId: OTHER_TENANT, key: 'bus_tracking', enabled: true },
        ],
      });
    });

    const login = async (who: string, email: string, slug = 'bus-trips') => {
      const res = await http()
        .post('/api/v1/auth/login')
        .send({ email, password: PASSWORD, tenantSlug: slug })
        .expect(200);
      tokens[who] = res.body.accessToken as string;
    };
    await login('admin', 'admin@bus.example');
    await login('teacher', 'teacher@bus.example');
    await login('d1', 'd1@bus.example');
    await login('d2', 'd2@bus.example');
    await login('d3', 'd3@bus.example', 'bus-trips-2');
    await login('p1', 'p1@bus.example');
    await login('p2', 'p2@bus.example');
  });

  afterAll(async () => {
    await withPlatform(prisma, (tx) =>
      tx.tenant.deleteMany({ where: { id: { in: [TENANT, OTHER_TENANT] } } }),
    );
    await app.close();
  });

  it('shows a driver only their own bus, route and stops', async () => {
    const res = await http().get('/api/v1/driver/me').set(auth('d1')).expect(200);
    expect(res.body.buses).toHaveLength(1);
    expect(res.body.buses[0].id).toBe(busId);
    expect(res.body.buses[0].route.stops[0].name).toBe('Gate 3');
    expect(res.body.buses[0].trip).toBeNull();
  });

  it('refuses the driver app to anyone without the driver role', async () => {
    await http().get('/api/v1/driver/me').set(auth('teacher')).expect(403);
    await http().get('/api/v1/driver/me').set(auth('p1')).expect(403);
    await http().post('/api/v1/driver/trips').set(auth('admin')).send({ busId }).expect(403);
  });

  it('shows no position to a parent before a trip starts', async () => {
    const res = await http()
      .get(`/api/v1/parent/bus?studentId=${childOnBus}`)
      .set(auth('p1'))
      .expect(200);
    expect(res.body.assigned).toBe(true);
    expect(res.body.stop.name).toBe('Gate 3');
    expect(res.body.buses).toHaveLength(1); // only the round-1 bus serves this child
    expect(res.body.buses[0].trip).toBeNull();
  });

  it('lets a driver start a trip only on their own bus', async () => {
    await http().post('/api/v1/driver/trips').set(auth('d2')).send({ busId }).expect(403);
    await http().post('/api/v1/driver/trips').set(auth('d3')).send({ busId }).expect(403);
    // The bus is kept for the afternoon 1st trip: it can't run the 2nd one.
    await http()
      .post('/api/v1/driver/trips')
      .set(auth('d1'))
      .send({ busId, tripRound: 2 })
      .expect(400);
    const res = await http()
      .post('/api/v1/driver/trips')
      .set(auth('d1'))
      .send({ busId })
      .expect(201);
    tripId = res.body.id;
    expect(res.body.resumed).toBe(false);
    const again = await http()
      .post('/api/v1/driver/trips')
      .set(auth('d1'))
      .send({ busId })
      .expect(201);
    expect(again.body).toMatchObject({ id: tripId, resumed: true });
  });

  it('accepts positions only from the driver of the trip', async () => {
    await http()
      .post(`/api/v1/driver/trips/${tripId}/points`)
      .set(auth('d2'))
      .send({ points: [point(5)] })
      .expect(404);
    await http()
      .post(`/api/v1/driver/trips/${tripId}/points`)
      .set(auth('d3'))
      .send({ points: [point(5)] })
      .expect(404);
    const res = await http()
      .post(`/api/v1/driver/trips/${tripId}/points`)
      .set(auth('d1'))
      .send({ points: [point(30), point(20, 31.9505), point(10, 32.6)] }) // the last one jumps 70 km
      .expect(200);
    expect(res.body.accepted).toBe(2);
  });

  it('rejects malformed positions', async () => {
    await http()
      .post(`/api/v1/driver/trips/${tripId}/points`)
      .set(auth('d1'))
      .send({ points: [{ lat: 200, lng: 35, at: new Date().toISOString() }] })
      .expect(400);
    await http()
      .post(`/api/v1/driver/trips/${tripId}/points`)
      .set(auth('d1'))
      .send({ points: Array.from({ length: 121 }, (_, i) => point(i)) })
      .expect(400);
  });

  it("shows a parent their own child's bus live, and nothing else", async () => {
    const res = await http()
      .get(`/api/v1/parent/bus?studentId=${childOnBus}`)
      .set(auth('p1'))
      .expect(200);
    expect(res.body.buses[0].trip.position).toMatchObject({
      lat: 31.9505,
      lng: 35.91,
      fresh: true,
    });
    expect(res.body.buses[0]).not.toHaveProperty('id');

    // The same parent's other child rides round 2: the round-1 trip is not theirs to see.
    const round2 = await http()
      .get(`/api/v1/parent/bus?studentId=${childRound2}`)
      .set(auth('p1'))
      .expect(200);
    expect(round2.body.buses).toHaveLength(1);
    expect(round2.body.buses[0].plateNumber).toBe('B-2');
    expect(round2.body.buses[0].trip).toBeNull();

    // Another family cannot ask about this child.
    await http().get(`/api/v1/parent/bus?studentId=${childOnBus}`).set(auth('p2')).expect(403);
    // A child with no bus gets "not assigned", not someone else's bus.
    const none = await http()
      .get(`/api/v1/parent/bus?studentId=${strangerChild}`)
      .set(auth('p2'))
      .expect(200);
    expect(none.body).toEqual({ assigned: false });
    // Staff without a parent profile cannot use the parent view.
    await http().get(`/api/v1/parent/bus?studentId=${childOnBus}`).set(auth('admin')).expect(403);
  });

  it('shows the office every bus, the trip history and its path', async () => {
    const live = await http().get('/api/v1/bus/live').set(auth('admin')).expect(200);
    const mine = live.body.find((b: { id: string }) => b.id === busId);
    expect(mine.trip.position.lat).toBe(31.9505);
    expect(mine.driver.firstNameEn).toBe('Khaled');
    const trips = await http().get('/api/v1/bus/trips').set(auth('admin')).expect(200);
    expect(trips.body.map((t: { id: string }) => t.id)).toContain(tripId);
    const path = await http()
      .get(`/api/v1/bus/trips/${tripId}/points`)
      .set(auth('admin'))
      .expect(200);
    expect(path.body).toHaveLength(2);
    await http().get('/api/v1/bus/live').set(auth('teacher')).expect(403);
    await http().get(`/api/v1/bus/trips/${tripId}/points`).set(auth('p1')).expect(403);
  });

  it('lets only the office place a stop on the map', async () => {
    const res = await http()
      .patch(`/api/v1/bus/routes/stops/${stopId}/location`)
      .set(auth('admin'))
      .send({ lat: 31.961, lng: 35.921 })
      .expect(200);
    expect([res.body.lat, res.body.lng]).toEqual([31.961, 35.921]);
    for (const who of ['d1', 'teacher', 'p1']) {
      await http()
        .patch(`/api/v1/bus/routes/stops/${stopId}/location`)
        .set(auth(who))
        .send({ lat: 0, lng: 0 })
        .expect(403);
    }
    await http()
      .patch(`/api/v1/bus/routes/stops/${stopId}/location`)
      .set(auth('admin'))
      .send({ lat: 91, lng: 0 })
      .expect(400);
    await http()
      .patch('/api/v1/bus/routes/stops/00000000-0000-4000-8000-000000000000/location')
      .set(auth('admin'))
      .send({ lat: 1, lng: 1 })
      .expect(404);
  });

  it('keeps one open trip per bus', async () => {
    // Move the bus to driver 2 while driver 1's trip is open: driver 2 must wait for it to end.
    await withPlatform(prisma, async (tx) => {
      const d2 = await tx.bus.findUniqueOrThrow({
        where: { id: otherBusId },
        select: { driverId: true },
      });
      await tx.bus.update({ where: { id: busId }, data: { driverId: d2.driverId } });
    });
    await http().post('/api/v1/driver/trips').set(auth('d2')).send({ busId }).expect(409);
    // Driver 1 is no longer assigned: their phone is told the trip ended and stops sharing.
    await http()
      .post(`/api/v1/driver/trips/${tripId}/points`)
      .set(auth('d1'))
      .send({ points: [point(1, 31.951)] })
      .expect(409);
    const res = await http()
      .post('/api/v1/driver/trips')
      .set(auth('d2'))
      .send({ busId })
      .expect(201);
    await http().post(`/api/v1/driver/trips/${res.body.id}/end`).set(auth('d2')).expect(200);
  });

  it('stops sharing when the trip ends', async () => {
    const parent = await http()
      .get(`/api/v1/parent/bus?studentId=${childOnBus}`)
      .set(auth('p1'))
      .expect(200);
    expect(parent.body.buses[0].trip).toBeNull();
  });

  it('ends a forgotten trip after 20 minutes without moving, and forgets the live position', async () => {
    const res = await http()
      .post('/api/v1/driver/trips')
      .set(auth('d2'))
      .send({ busId: otherBusId })
      .expect(201);
    // Started 25 minutes ago and parked since: the next upload is refused and the trip ends.
    await withPlatform(prisma, (tx) =>
      tx.busTrip.update({
        where: { id: res.body.id },
        data: { startedAt: new Date(now() - 25 * 60_000) },
      }),
    );
    await http()
      .post(`/api/v1/driver/trips/${res.body.id}/points`)
      .set(auth('d2'))
      .send({ points: [point(1)] })
      .expect(409);
    const trip = await withPlatform(prisma, (tx) =>
      tx.busTrip.findUniqueOrThrow({ where: { id: res.body.id } }),
    );
    expect(trip.endReason).toBe('IDLE');
    expect([trip.lastLat, trip.lastLng]).toEqual([null, null]);
    const bus = await withPlatform(prisma, (tx) =>
      tx.bus.findUniqueOrThrow({ where: { id: otherBusId } }),
    );
    expect([bus.lastLat, bus.lastSeenAt]).toEqual([null, null]);
  });

  it('ends a trip automatically after three hours', async () => {
    const res = await http()
      .post('/api/v1/driver/trips')
      .set(auth('d2'))
      .send({ busId: otherBusId })
      .expect(201);
    await withPlatform(prisma, (tx) =>
      tx.busTrip.update({
        where: { id: res.body.id },
        data: { startedAt: new Date(now() - 3 * 3_600_000 - 60_000) },
      }),
    );
    await http()
      .post(`/api/v1/driver/trips/${res.body.id}/points`)
      .set(auth('d2'))
      .send({ points: [point(1)] })
      .expect(409);
    const trip = await withPlatform(prisma, (tx) =>
      tx.busTrip.findUniqueOrThrow({ where: { id: res.body.id } }),
    );
    expect(trip.endReason).toBe('TIMEOUT');
  });

  it('lets the office end a trip a driver forgot', async () => {
    const res = await http()
      .post('/api/v1/driver/trips')
      .set(auth('d2'))
      .send({ busId: otherBusId })
      .expect(201);
    await http().post(`/api/v1/bus/trips/${res.body.id}/end`).set(auth('teacher')).expect(403);
    const ended = await http()
      .post(`/api/v1/bus/trips/${res.body.id}/end`)
      .set(auth('admin'))
      .expect(200);
    expect(ended.body.endReason).toBe('OFFICE');
  });

  it('turns bus tracking and the driver app off when the plan leaves bus tracking out', async () => {
    // The school's plan says no to bus tracking (a per-school plan override stands in for a plan
    // without it). The module switch stays on: the plan alone must close every bus door.
    await withPlatform(prisma, (tx) =>
      tx.tenantFeatureOverride.create({
        data: { tenantId: TENANT, key: 'bus_tracking', enabled: false },
      }),
    );
    subscriptions.invalidate(TENANT);
    try {
      await http().get('/api/v1/driver/me').set(auth('d1')).expect(403);
      await http().post('/api/v1/driver/trips').set(auth('d1')).send({ busId }).expect(403);
      await http().get(`/api/v1/parent/bus?studentId=${childOnBus}`).set(auth('p1')).expect(403);
      await http().get('/api/v1/bus/live').set(auth('admin')).expect(403);
      await http().get('/api/v1/bus/routes').set(auth('admin')).expect(403);

      // The school cannot switch it on while the plan leaves it out, but can switch it off.
      const flags = await http().get('/api/v1/feature-flags').set(auth('admin')).expect(200);
      const bus = (flags.body as Array<{ key: string; includedInPlan: boolean }>).find(
        (f) => f.key === 'bus_tracking',
      );
      expect(bus?.includedInPlan).toBe(false);
      await http()
        .put('/api/v1/feature-flags/bus_tracking')
        .set(auth('admin'))
        .send({ enabled: true })
        .expect(403);
    } finally {
      await withPlatform(prisma, (tx) =>
        tx.tenantFeatureOverride.deleteMany({ where: { tenantId: TENANT, key: 'bus_tracking' } }),
      );
      subscriptions.invalidate(TENANT);
    }

    // Back on the plan: the same doors open again.
    await http().get('/api/v1/driver/me').set(auth('d1')).expect(200);
    const flags = await http().get('/api/v1/feature-flags').set(auth('admin')).expect(200);
    const bus = (flags.body as Array<{ key: string; includedInPlan: boolean }>).find(
      (f) => f.key === 'bus_tracking',
    );
    expect(bus?.includedInPlan).toBe(true);
  });
});
