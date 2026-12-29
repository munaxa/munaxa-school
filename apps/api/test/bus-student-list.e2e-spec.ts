/**
 * End-to-end tests for the bus student list (owner, 26 Dec 2026) against a real PostgreSQL with RLS:
 * the driver, or the bus assistant when the bus has one, ticks each child of the trip on, off or not
 * here; parents are told once per tap; a parent can say their child is not riding on a day, which
 * takes the child off the list and reminds the parent that morning.
 */
import { Test } from '@nestjs/testing';
import { ValidationPipe, VersioningType, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { PasswordService } from '../src/auth/services/password.service';
import { RbacService } from '../src/auth/services/rbac.service';
import { withPlatform } from '../src/prisma/tenant.helpers';
import { BusSkipReminderWorker } from '../src/advanced/bus-trips/bus-skip-reminder.worker';
import { schoolClock } from '../src/advanced/bus-trips/bus-trip.logic';
import { RoleKey } from '@school/domain';

const TENANT = 'b2b2b2b2-7777-4777-8777-b2b2b2b2b2b2';
const OTHER_TENANT = 'b3b3b3b3-7777-4777-8777-b3b3b3b3b3b3';
const PASSWORD = 'Sup3rSecret!';

describe('Bus student list (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let worker: BusSkipReminderWorker;
  const tokens: Record<string, string> = {};
  let busId: string;
  let assistantId: string;
  let lina: string; // stop A, both afternoon trips
  let omar: string; // stop B
  let sara: string; // stop A, afternoon 2nd trip only
  let otherRouteKid: string;
  let parent1UserId: string;
  let parent2UserId: string;
  let tripId: string;
  let ref = 0;

  const auth = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const http = () => request(app.getHttpServer());
  const mark = (studentId: string, kind: string, clientRef = `tap-${++ref}-xxxxxxxx`) => ({
    studentId,
    kind,
    at: new Date().toISOString(),
    clientRef,
  });
  const today = () => schoolClock('Asia/Amman', new Date()).day;
  const statusOf = (riders: { studentId: string; status: string }[], id: string) =>
    riders.find((r) => r.studentId === id)?.status;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    prisma = moduleRef.get(PrismaService);
    worker = moduleRef.get(BusSkipReminderWorker);
    const passwords = moduleRef.get(PasswordService);
    const rbac = moduleRef.get(RbacService);
    const hash = await passwords.hash(PASSWORD);

    await withPlatform(prisma, async (tx) => {
      await tx.tenant.deleteMany({ where: { id: { in: [TENANT, OTHER_TENANT] } } });
      await tx.tenant.create({
        data: { id: TENANT, name: 'list', slug: 'bus-list', status: 'ACTIVE' },
      });
      await tx.tenant.create({
        data: { id: OTHER_TENANT, name: 'list2', slug: 'bus-list-2', status: 'ACTIVE' },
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
      const mkStaff = async (tenantId: string, email: string, name: string, role: RoleKey) => {
        const u = await mkUser(tenantId, email, role);
        return tx.employee.create({
          data: {
            tenantId,
            userId: u.id,
            firstNameEn: name,
            lastNameEn: 'Staff',
            firstNameAr: 'موظف',
            lastNameAr: 'الحافلة',
            jobTitle: 'Bus',
          },
        });
      };
      const mkParent = async (email: string) => {
        const u = await mkUser(TENANT, email, RoleKey.Parent);
        const p = await tx.parent.create({
          data: {
            tenantId: TENANT,
            userId: u.id,
            firstNameEn: 'Parent',
            lastNameEn: email,
            firstNameAr: 'ولي',
            lastNameAr: 'الأمر',
          },
        });
        return { parent: p, userId: u.id };
      };
      const mkStudent = (name: string) =>
        tx.student.create({
          data: {
            tenantId: TENANT,
            firstNameEn: name,
            lastNameEn: 'Rider',
            firstNameAr: 'طالب',
            lastNameAr: 'الحافلة',
            qrCode: `bus-list-${name}`,
          },
        });

      await mkUser(TENANT, 'admin@list.example', RoleKey.SchoolAdmin);
      const driver = await mkStaff(TENANT, 'd1@list.example', 'Khaled', RoleKey.BusDriver);
      const assistant = await mkStaff(TENANT, 'a1@list.example', 'Huda', RoleKey.BusSupervisor);
      assistantId = assistant.id;
      await mkStaff(OTHER_TENANT, 'd9@list.example', 'Sami', RoleKey.BusDriver);
      const p1 = await mkParent('p1@list.example');
      const p2 = await mkParent('p2@list.example');
      parent1UserId = p1.userId;
      parent2UserId = p2.userId;

      const route = await tx.busRoute.create({
        data: { tenantId: TENANT, name: 'North', morningTime: '06:40' },
      });
      const otherRoute = await tx.busRoute.create({ data: { tenantId: TENANT, name: 'South' } });
      const stopA = await tx.busStop.create({
        data: {
          tenantId: TENANT,
          routeId: route.id,
          name: 'Stop A',
          sequence: 1,
          pickupTime: '00:30',
        },
      });
      const stopB = await tx.busStop.create({
        data: { tenantId: TENANT, routeId: route.id, name: 'Stop B', sequence: 2 },
      });
      busId = (
        await tx.bus.create({
          data: { tenantId: TENANT, routeId: route.id, plateNumber: 'L-1', driverId: driver.id },
        })
      ).id;

      const [s1, s2, s3, s4] = [
        await mkStudent('Lina'),
        await mkStudent('Omar'),
        await mkStudent('Sara'),
        await mkStudent('Far'),
      ];
      lina = s1.id;
      omar = s2.id;
      sara = s3.id;
      otherRouteKid = s4.id;
      await tx.parentStudent.createMany({
        data: [
          { tenantId: TENANT, parentId: p1.parent.id, studentId: lina, relation: 'FATHER' },
          { tenantId: TENANT, parentId: p2.parent.id, studentId: omar, relation: 'MOTHER' },
        ],
      });
      await tx.studentBusAssignment.createMany({
        data: [
          { tenantId: TENANT, studentId: lina, routeId: route.id, stopId: stopA.id, tripRound: 3 },
          { tenantId: TENANT, studentId: omar, routeId: route.id, stopId: stopB.id, tripRound: 1 },
          { tenantId: TENANT, studentId: sara, routeId: route.id, stopId: stopA.id, tripRound: 2 },
          { tenantId: TENANT, studentId: otherRouteKid, routeId: otherRoute.id },
        ],
      });
      await tx.featureFlag.createMany({
        data: [
          { tenantId: TENANT, key: 'bus_tracking', enabled: true },
          { tenantId: OTHER_TENANT, key: 'bus_tracking', enabled: true },
        ],
      });
    });

    const login = async (who: string, email: string, slug = 'bus-list') => {
      const res = await http()
        .post('/api/v1/auth/login')
        .send({ email, password: PASSWORD, tenantSlug: slug })
        .expect(200);
      tokens[who] = res.body.accessToken as string;
    };
    await login('admin', 'admin@list.example');
    await login('d1', 'd1@list.example');
    await login('a1', 'a1@list.example');
    await login('d9', 'd9@list.example', 'bus-list-2');
    await login('p1', 'p1@list.example');
    await login('p2', 'p2@list.example');
  });

  afterAll(async () => {
    await withPlatform(prisma, (tx) =>
      tx.tenant.deleteMany({ where: { id: { in: [TENANT, OTHER_TENANT] } } }),
    );
    await app.close();
  });

  it("lists the morning trip's children by stop, for the driver to tick", async () => {
    const start = await http()
      .post('/api/v1/driver/trips')
      .set(auth('d1'))
      .send({ busId, tripRound: 0 })
      .expect(201);
    tripId = start.body.id;
    const res = await http()
      .get(`/api/v1/driver/trips/${tripId}/riders`)
      .set(auth('d1'))
      .expect(200);
    expect(res.body.canMark).toBe(true);
    // The morning trip carries every child of the route; stop A comes first.
    expect(res.body.riders.map((r: { firstNameEn: string }) => r.firstNameEn)).toEqual([
      'Lina',
      'Sara',
      'Omar',
    ]);
    expect(res.body.riders.every((r: { status: string }) => r.status === 'waiting')).toBe(true);
  });

  it('stores got on / not here once and tells the parents', async () => {
    const tapLina = mark(lina, 'on', 'tap-lina-on-0001');
    const res = await http()
      .post(`/api/v1/driver/trips/${tripId}/marks`)
      .set(auth('d1'))
      .send({ marks: [tapLina, mark(omar, 'not_here')] })
      .expect(200);
    expect(res.body.saved).toBe(2);
    expect(statusOf(res.body.riders, lina)).toBe('on');
    expect(statusOf(res.body.riders, omar)).toBe('not_here');
    // A resend (the phone was offline) is stored once and tells nobody again.
    const again = await http()
      .post(`/api/v1/driver/trips/${tripId}/marks`)
      .set(auth('d1'))
      .send({ marks: [tapLina] })
      .expect(200);
    expect(again.body.saved).toBe(0);
    const notes = await withPlatform(prisma, (tx) =>
      tx.notification.findMany({ where: { tenantId: TENANT, userId: parent1UserId } }),
    );
    expect(notes.filter((n) => n.type === 'BusBoarded')).toHaveLength(1);
    const events = await withPlatform(prisma, (tx) =>
      tx.busAttendanceEvent.findMany({ where: { tenantId: TENANT, tripId } }),
    );
    expect(events.map((e) => e.eventType).sort()).toEqual(['BOARD_AM', 'NOT_HERE_AM']);
  });

  it('skips a child who is not on this trip, and a got off for a child not on the bus', async () => {
    const other = await http()
      .post(`/api/v1/driver/trips/${tripId}/marks`)
      .set(auth('d1'))
      .send({ marks: [mark(otherRouteKid, 'on')] })
      .expect(200);
    expect(other.body).toMatchObject({ saved: 0, skipped: [otherRouteKid] });
    const res = await http()
      .post(`/api/v1/driver/trips/${tripId}/marks`)
      .set(auth('d1'))
      .send({ marks: [mark(omar, 'off')] })
      .expect(200);
    expect(res.body.saved).toBe(0);
  });

  it('undoes a wrong tap', async () => {
    const res = await http()
      .post(`/api/v1/driver/trips/${tripId}/marks/undo`)
      .set(auth('d1'))
      .send({ studentId: omar, kind: 'not_here' })
      .expect(200);
    expect(statusOf(res.body.riders, omar)).toBe('waiting');
  });

  it('marks arrival at school as ARRIVE_SCHOOL (what the absence alert reads)', async () => {
    const res = await http()
      .post(`/api/v1/driver/trips/${tripId}/marks`)
      .set(auth('d1'))
      .send({ marks: [mark(lina, 'off')] })
      .expect(200);
    expect(statusOf(res.body.riders, lina)).toBe('off');
    // Got on can't be undone while the child is marked off.
    await http()
      .post(`/api/v1/driver/trips/${tripId}/marks/undo`)
      .set(auth('d1'))
      .send({ studentId: lina, kind: 'on' })
      .expect(409);
    const view = await http()
      .get(`/api/v1/parent/bus?studentId=${lina}`)
      .set(auth('p1'))
      .expect(200);
    expect(view.body.today.map((e: { event: string }) => e.event)).toEqual([
      'BOARD_AM',
      'ARRIVE_SCHOOL',
    ]);
  });

  it('keeps another school out', async () => {
    await http().get(`/api/v1/driver/trips/${tripId}/riders`).set(auth('d9')).expect(404);
    await http()
      .post(`/api/v1/driver/trips/${tripId}/marks`)
      .set(auth('d9'))
      .send({ marks: [mark(omar, 'on')] })
      .expect(404);
  });

  it('a driver moved off the bus loses the trip', async () => {
    const before = await withPlatform(prisma, (tx) =>
      tx.bus.findUniqueOrThrow({ where: { id: busId }, select: { driverId: true } }),
    );
    await withPlatform(prisma, (tx) =>
      tx.bus.update({ where: { id: busId }, data: { driverId: null } }),
    );
    await http().get(`/api/v1/driver/trips/${tripId}/riders`).set(auth('d1')).expect(404);
    await withPlatform(prisma, (tx) =>
      tx.bus.update({ where: { id: busId }, data: { driverId: before.driverId } }),
    );
  });

  it('lets only the bus assistant tick when the bus has one', async () => {
    // The office picks the bus assistant (never the driver of the same bus).
    const driverId = (
      await withPlatform(prisma, (tx) =>
        tx.bus.findUniqueOrThrow({ where: { id: busId }, select: { driverId: true } }),
      )
    ).driverId!;
    await http()
      .patch(`/api/v1/bus/vehicles/${busId}`)
      .set(auth('admin'))
      .send({ assistantId: driverId })
      .expect(400);
    const saved = await http()
      .patch(`/api/v1/bus/vehicles/${busId}`)
      .set(auth('admin'))
      .send({ assistantId })
      .expect(200);
    expect(saved.body.assistant.firstNameEn).toBe('Huda');
    await http()
      .post(`/api/v1/driver/trips/${tripId}/marks`)
      .set(auth('d1'))
      .send({ marks: [mark(omar, 'on')] })
      .expect(403);
    const me = await http().get('/api/v1/driver/me').set(auth('a1')).expect(200);
    expect(me.body.buses[0].role).toBe('assistant');
    expect(me.body.buses[0].marker).toBe('assistant');
    expect(me.body.buses[0].trip.tripId).toBe(tripId); // follows the driver's trip
    const drv = await http().get('/api/v1/driver/me').set(auth('d1')).expect(200);
    expect(drv.body.buses[0].assistant.firstNameEn).toBe('Huda');
    const res = await http()
      .post(`/api/v1/driver/trips/${tripId}/marks`)
      .set(auth('a1'))
      .send({ marks: [mark(omar, 'on')] })
      .expect(200);
    expect(statusOf(res.body.riders, omar)).toBe('on');
    // The assistant can't start or end trips.
    await http().post('/api/v1/driver/trips').set(auth('a1')).send({ busId }).expect(403);
    await http().post(`/api/v1/driver/trips/${tripId}/end`).set(auth('a1')).expect(404);
  });

  it("lets a parent say their child isn't riding, only for their own child", async () => {
    await http()
      .post('/api/v1/parent/bus/skips')
      .set(auth('p2'))
      .send({ studentId: lina, date: today(), morning: true, afternoon: false })
      .expect(403);
    await http()
      .post('/api/v1/parent/bus/skips')
      .set(auth('p1'))
      .send({ studentId: lina, date: '2020-01-01', morning: true, afternoon: false })
      .expect(400);
    await http()
      .post('/api/v1/parent/bus/skips')
      .set(auth('p1'))
      .send({ studentId: lina, date: today(), morning: false, afternoon: false })
      .expect(400);
    const saved = await http()
      .post('/api/v1/parent/bus/skips')
      .set(auth('p1'))
      .send({ studentId: lina, date: today(), morning: true, afternoon: false })
      .expect(200);
    const list = await http()
      .get(`/api/v1/parent/bus/skips?studentId=${lina}`)
      .set(auth('p1'))
      .expect(200);
    expect(list.body).toHaveLength(1);
    const riders = await http()
      .get(`/api/v1/driver/trips/${tripId}/riders`)
      .set(auth('a1'))
      .expect(200);
    const row = riders.body.riders.find((r: { studentId: string }) => r.studentId === lina);
    expect(row.notRiding).toBe(true);

    // A child the parent said is not riding is never ticked "not here" (no false alert).
    await withPlatform(prisma, (tx) =>
      tx.studentBusSkip.create({
        data: {
          tenantId: TENANT,
          studentId: sara,
          date: new Date(`${today()}T00:00:00Z`),
          morning: true,
          afternoon: false,
          remind: false,
        },
      }),
    );
    const notHere = await http()
      .post(`/api/v1/driver/trips/${tripId}/marks`)
      .set(auth('a1'))
      .send({ marks: [mark(sara, 'not_here')] })
      .expect(200);
    expect(notHere.body).toMatchObject({ saved: 0, skipped: [sara] });

    // The reminder: Lina's stop is at 00:30, so it is due from 00:00 school time: once.
    const sent = await worker.tick();
    expect(sent).toBeGreaterThanOrEqual(1);
    expect(await worker.tick()).toBe(0);
    const reminders = await withPlatform(prisma, (tx) =>
      tx.notification.findMany({
        where: { tenantId: TENANT, userId: parent1UserId, type: 'BusNotRidingReminder' },
      }),
    );
    expect(reminders).toHaveLength(1);

    await http()
      .delete(`/api/v1/parent/bus/skips/${saved.body.id}?studentId=${omar}`)
      .set(auth('p2'))
      .expect(404);
    await http()
      .delete(`/api/v1/parent/bus/skips/${saved.body.id}?studentId=${lina}`)
      .set(auth('p1'))
      .expect(200);
  });

  it('lists only the riders of an afternoon trip', async () => {
    await http().post(`/api/v1/driver/trips/${tripId}/end`).set(auth('d1')).expect(200);
    const start = await http()
      .post('/api/v1/driver/trips')
      .set(auth('d1'))
      .send({ busId, tripRound: 1 })
      .expect(201);
    const res = await http()
      .get(`/api/v1/driver/trips/${start.body.id}/riders`)
      .set(auth('a1'))
      .expect(200);
    // Sara rides only the 2nd trip.
    expect(res.body.riders.map((r: { firstNameEn: string }) => r.firstNameEn).sort()).toEqual([
      'Lina',
      'Omar',
    ]);
    const tap = await http()
      .post(`/api/v1/driver/trips/${start.body.id}/marks`)
      .set(auth('a1'))
      .send({ marks: [mark(omar, 'on')] })
      .expect(200);
    expect(tap.body.saved).toBe(1);
    const events = await withPlatform(prisma, (tx) =>
      tx.busAttendanceEvent.findMany({ where: { tenantId: TENANT, tripId: start.body.id } }),
    );
    expect(events.map((e) => e.eventType)).toEqual(['BOARD_PM']);

    // Taps made just before the trip ended still arrive when the phone sends them late.
    await http().post(`/api/v1/driver/trips/${start.body.id}/end`).set(auth('d1')).expect(200);
    await http().get(`/api/v1/driver/trips/${start.body.id}/riders`).set(auth('a1')).expect(409);
    const late = await http()
      .post(`/api/v1/driver/trips/${start.body.id}/marks`)
      .set(auth('a1'))
      .send({ marks: [mark(omar, 'off')] })
      .expect(200);
    expect(late.body.saved).toBe(1);
    const trip = await withPlatform(prisma, (tx) =>
      tx.busTrip.findUniqueOrThrow({ where: { id: start.body.id } }),
    );
    const off = await withPlatform(prisma, (tx) =>
      tx.busAttendanceEvent.findFirstOrThrow({
        where: { tripId: start.body.id, eventType: 'ARRIVE_HOME' },
      }),
    );
    expect(off.occurredAt.getTime()).toBeLessThanOrEqual(trip.endedAt!.getTime());
  });

  it("tells parents when their child's stop is the next drop-off", async () => {
    const nextNotices = (userId: string) =>
      withPlatform(prisma, (tx) =>
        tx.notification.findMany({ where: { tenantId: TENANT, userId, type: 'BusNextDropOff' } }),
      );
    const start = await http()
      .post('/api/v1/driver/trips')
      .set(auth('d1'))
      .send({ busId, tripRound: 1 })
      .expect(201);
    const marks = `/api/v1/driver/trips/${start.body.id}/marks`;
    // Lina is still to get on at school: nobody is next yet.
    await http()
      .post(marks)
      .set(auth('a1'))
      .send({ marks: [mark(omar, 'on')] })
      .expect(200);
    expect(await nextNotices(parent2UserId)).toHaveLength(0);
    // Everyone is on: Stop B (last in the morning order) is first off, so Omar's mother is told.
    await http()
      .post(marks)
      .set(auth('a1'))
      .send({ marks: [mark(lina, 'on')] })
      .expect(200);
    expect(await nextNotices(parent2UserId)).toHaveLength(1);
    expect(await nextNotices(parent1UserId)).toHaveLength(0);
    // Omar gets off: Lina's stop is next. Each family is told once.
    await http()
      .post(marks)
      .set(auth('a1'))
      .send({ marks: [mark(omar, 'off')] })
      .expect(200);
    expect(await nextNotices(parent1UserId)).toHaveLength(1);
    expect(await nextNotices(parent2UserId)).toHaveLength(1);
    await http().post(`/api/v1/driver/trips/${start.body.id}/end`).set(auth('d1')).expect(200);
  });
});
