/**
 * End-to-end tests for student home locations and shared stops (owner, 27 Dec 2026) against a real
 * PostgreSQL with RLS: the office saves where a child lives (the parent points at the map at
 * registration); a parent may move it up to 2 km from the office's point, or send one that waits
 * for the office; a child with no shared stop is picked up at home and the driver sees it; drivers
 * set nothing.
 */
import { Test } from '@nestjs/testing';
import { ValidationPipe, VersioningType, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { PasswordService } from '../src/auth/services/password.service';
import { RbacService } from '../src/auth/services/rbac.service';
import { withPlatform } from '../src/prisma/tenant.helpers';
import { RoleKey } from '@school/domain';

const TENANT = 'b4b4b4b4-7777-4777-8777-b4b4b4b4b4b4';
const PASSWORD = 'Sup3rSecret!';
const HOME = { lat: 31.95, lng: 35.91 };
/** About `m` metres north of HOME. */
const north = (m: number) => ({ lat: HOME.lat + m / 111_195, lng: HOME.lng });

describe('Student home locations (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const tokens: Record<string, string> = {};
  let busId: string;
  let stopId: string;
  let hala: string; // no shared stop: picked up at home
  let lina: string; // at the shared stop
  let yazan: string; // no office point yet

  const auth = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    prisma = moduleRef.get(PrismaService);
    const passwords = moduleRef.get(PasswordService);
    const rbac = moduleRef.get(RbacService);
    const hash = await passwords.hash(PASSWORD);

    await withPlatform(prisma, async (tx) => {
      await tx.tenant.deleteMany({ where: { id: TENANT } });
      await tx.tenant.create({
        data: { id: TENANT, name: 'homes', slug: 'bus-homes', status: 'ACTIVE' },
      });
      await rbac.provisionTenantRoles(tx, TENANT);

      const mkUser = async (email: string, role: RoleKey) => {
        const u = await tx.user.create({
          data: {
            tenantId: TENANT,
            email,
            status: 'ACTIVE',
            passwordHash: hash,
            mustChangePassword: false,
          },
        });
        await rbac.assignRole(tx, TENANT, u.id, role);
        return u;
      };
      const mkParent = async (email: string) => {
        const u = await mkUser(email, RoleKey.Parent);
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
      const mkStudent = (name: string) =>
        tx.student.create({
          data: {
            tenantId: TENANT,
            firstNameEn: name,
            lastNameEn: 'Rider',
            firstNameAr: 'طالب',
            lastNameAr: 'الحافلة',
            qrCode: `bus-homes-${name}`,
          },
        });

      await mkUser('admin@homes.example', RoleKey.SchoolAdmin);
      await mkUser('sup@homes.example', RoleKey.BusSupervisor);
      const du = await mkUser('d1@homes.example', RoleKey.BusDriver);
      const driver = await tx.employee.create({
        data: {
          tenantId: TENANT,
          userId: du.id,
          firstNameEn: 'Khaled',
          lastNameEn: 'Driver',
          firstNameAr: 'خالد',
          lastNameAr: 'السائق',
          jobTitle: 'Driver',
        },
      });
      const p1 = await mkParent('p1@homes.example');
      const p2 = await mkParent('p2@homes.example');

      const route = await tx.busRoute.create({ data: { tenantId: TENANT, name: 'North' } });
      stopId = (
        await tx.busStop.create({
          data: {
            tenantId: TENANT,
            routeId: route.id,
            name: 'Square',
            sequence: 1,
            ...north(3000),
          },
        })
      ).id;
      busId = (
        await tx.bus.create({
          data: { tenantId: TENANT, routeId: route.id, plateNumber: 'H-1', driverId: driver.id },
        })
      ).id;
      hala = (await mkStudent('Hala')).id;
      lina = (await mkStudent('Lina')).id;
      yazan = (await mkStudent('Yazan')).id;
      await tx.parentStudent.createMany({
        data: [
          { tenantId: TENANT, parentId: p1.id, studentId: hala, relation: 'FATHER' },
          { tenantId: TENANT, parentId: p2.id, studentId: yazan, relation: 'MOTHER' },
        ],
      });
      await tx.studentBusAssignment.createMany({
        data: [
          { tenantId: TENANT, studentId: hala, routeId: route.id },
          { tenantId: TENANT, studentId: lina, routeId: route.id, stopId },
          { tenantId: TENANT, studentId: yazan, routeId: route.id },
        ],
      });
      await tx.featureFlag.create({
        data: { tenantId: TENANT, key: 'bus_tracking', enabled: true },
      });
    });

    const login = async (who: string, email: string) => {
      const res = await http()
        .post('/api/v1/auth/login')
        .send({ email, password: PASSWORD, tenantSlug: 'bus-homes' })
        .expect(200);
      tokens[who] = res.body.accessToken as string;
    };
    await login('admin', 'admin@homes.example');
    await login('d1', 'd1@homes.example');
    await login('sup', 'sup@homes.example');
    await login('p1', 'p1@homes.example');
    await login('p2', 'p2@homes.example');
  });

  afterAll(async () => {
    await withPlatform(prisma, (tx) => tx.tenant.deleteMany({ where: { id: TENANT } }));
    await app.close();
  });

  const driverStops = async () => {
    const res = await http().get('/api/v1/driver/me').set(auth('d1')).expect(200);
    return res.body.buses[0].route.stops as {
      id: string;
      home: boolean;
      sequence: number;
      lat: number | null;
    }[];
  };

  it('lets the office save a home, and the driver sees it as a stop', async () => {
    await http()
      .put(`/api/v1/bus/home-locations/students/${hala}`)
      .set(auth('admin'))
      .send(HOME)
      .expect(200);
    const got = await http()
      .get(`/api/v1/bus/home-locations/students/${hala}`)
      .set(auth('admin'))
      .expect(200);
    expect(got.body.home).toMatchObject({ ...HOME, confirmed: true, source: 'OFFICE' });
    const stops = await driverStops();
    expect(stops.map((s) => s.id)).toEqual([stopId, `home:${hala}`]);
    expect(stops.map((s) => s.sequence)).toEqual([1, 2]);
  });

  it('never lets a driver set a home', async () => {
    await http()
      .put(`/api/v1/bus/home-locations/students/${hala}`)
      .set(auth('d1'))
      .send(north(10))
      .expect(403);
  });

  it('shows homes to office roles only, never to a bus assistant', async () => {
    await http().get(`/api/v1/bus/home-locations/students/${hala}`).set(auth('sup')).expect(403);
    await http().get('/api/v1/bus/home-locations/review').set(auth('sup')).expect(403);
  });

  it('keeps a parent move waiting: the driver keeps the approved home until the office approves', async () => {
    const res = await http()
      .put('/api/v1/parent/home-location')
      .set(auth('p1'))
      .send({ studentId: hala, ...north(1500) })
      .expect(200);
    expect(res.body.home).toMatchObject({ ...HOME, confirmed: true, source: 'OFFICE' });
    // Floats come back from the database to about 15 digits.
    expect(res.body.home.pending.lat).toBeCloseTo(north(1500).lat, 9);
    expect(res.body.home.pending.lng).toBeCloseTo(HOME.lng, 9);
    expect(res.body.home.pending.metres).toBeGreaterThan(1490);
    expect(res.body.home.pending.metres).toBeLessThan(1510);
    const home = (await driverStops()).find((st) => st.id === `home:${hala}`);
    expect(home?.lat).toBeCloseTo(HOME.lat, 6);
    const review = await http()
      .get('/api/v1/bus/home-locations/review')
      .set(auth('admin'))
      .expect(200);
    expect(review.body.map((r: { studentId: string }) => r.studentId)).toEqual([hala]);
    const requestedAt = review.body[0].home.pending.requestedAt as string;

    // A newer change sent meanwhile is not approved by the office's older look.
    await http()
      .put('/api/v1/parent/home-location')
      .set(auth('p1'))
      .send({ studentId: hala, ...north(1800) })
      .expect(200);
    const stale = await http()
      .post(`/api/v1/bus/home-locations/students/${hala}/confirm`)
      .set(auth('admin'))
      .send({ requestedAt })
      .expect(409);
    expect(stale.body.code).toBe('HOME_CHANGED_AGAIN');

    // Deciding without naming the change looked at is refused.
    const unnamed = await http()
      .post(`/api/v1/bus/home-locations/students/${hala}/refuse`)
      .set(auth('admin'))
      .expect(400);
    expect(unnamed.body.code).toBe('HOME_REQUEST_UNNAMED');

    // Refused: the driver keeps the approved home, nothing waits.
    const latest = await http()
      .get(`/api/v1/bus/home-locations/students/${hala}`)
      .set(auth('admin'))
      .expect(200);
    const refused = await http()
      .post(`/api/v1/bus/home-locations/students/${hala}/refuse`)
      .set(auth('admin'))
      .send({ requestedAt: latest.body.home.pending.requestedAt })
      .expect(200);
    expect(refused.body.home).toMatchObject({ ...HOME, pending: null });
    await http()
      .post(`/api/v1/bus/home-locations/students/${hala}/refuse`)
      .set(auth('admin'))
      .expect(404);

    // Sent again and approved: the driver goes to the new place, and the 2 km count from it.
    const again = await http()
      .put('/api/v1/parent/home-location')
      .set(auth('p1'))
      .send({ studentId: hala, ...north(1500) })
      .expect(200);
    const approved = await http()
      .post(`/api/v1/bus/home-locations/students/${hala}/confirm`)
      .set(auth('admin'))
      .send({ requestedAt: again.body.home.pending.requestedAt })
      .expect(200);
    expect(approved.body.home).toMatchObject({ pending: null, source: 'PARENT' });
    expect(approved.body.home.lat).toBeCloseTo(north(1500).lat, 9);
    expect(approved.body.home.anchor.lat).toBeCloseTo(north(1500).lat, 9);
    const moved = (await driverStops()).find((st) => st.id === `home:${hala}`);
    expect(moved?.lat).toBeCloseTo(north(1500).lat, 6);

    // The office puts it back where it was.
    await http()
      .put(`/api/v1/bus/home-locations/students/${hala}`)
      .set(auth('admin'))
      .send(HOME)
      .expect(200);
  });

  it('lets a parent take a waiting change back by putting the pin on the approved home', async () => {
    await http()
      .put('/api/v1/parent/home-location')
      .set(auth('p1'))
      .send({ studentId: hala, ...north(900) })
      .expect(200);
    const back = await http()
      .put('/api/v1/parent/home-location')
      .set(auth('p1'))
      .send({ studentId: hala, ...HOME })
      .expect(200);
    expect(back.body.home.pending).toBeNull();
    const review = await http()
      .get('/api/v1/bus/home-locations/review')
      .set(auth('admin'))
      .expect(200);
    expect(review.body).toEqual([]);
  });

  it('refuses a parent move further than 2 km from the office point', async () => {
    const res = await http()
      .put('/api/v1/parent/home-location')
      .set(auth('p1'))
      .send({ studentId: hala, ...north(2600) })
      .expect(400);
    expect(res.body.code).toBe('HOME_TOO_FAR');
  });

  it("keeps parents away from other families' children", async () => {
    await http()
      .get('/api/v1/parent/home-location')
      .query({ studentId: hala })
      .set(auth('p2'))
      .expect(403);
    await http()
      .put('/api/v1/parent/home-location')
      .set(auth('p2'))
      .send({ studentId: hala, ...HOME })
      .expect(403);
  });

  it("holds a parent's first point until the office accepts it", async () => {
    const res = await http()
      .put('/api/v1/parent/home-location')
      .set(auth('p2'))
      .send({ studentId: yazan, ...north(800) })
      .expect(200);
    expect(res.body.home).toMatchObject({ confirmed: false, anchor: null });
    expect((await driverStops()).some((s) => s.id === `home:${yazan}`)).toBe(false);
    await http()
      .post(`/api/v1/bus/home-locations/students/${yazan}/confirm`)
      .set(auth('admin'))
      .send({ requestedAt: res.body.home.pending.requestedAt })
      .expect(200);
    expect((await driverStops()).some((s) => s.id === `home:${yazan}`)).toBe(true);
  });

  it('shows the home on the trip list of a child with no stop', async () => {
    const start = await http()
      .post('/api/v1/driver/trips')
      .set(auth('d1'))
      .send({ busId, tripRound: 0 })
      .expect(201);
    const tripId = start.body.id as string;
    const riders = await http()
      .get(`/api/v1/driver/trips/${tripId}/riders`)
      .set(auth('d1'))
      .expect(200);
    const halaRow = riders.body.riders.find((r: { studentId: string }) => r.studentId === hala);
    expect(halaRow.stop).toMatchObject({ id: `home:${hala}`, home: true });
    const linaRow = riders.body.riders.find((r: { studentId: string }) => r.studentId === lina);
    expect(linaRow.stop).toMatchObject({ id: stopId, home: false });
    // Directions are off in tests: no path, nothing asked of Amazon.
    const route = await http()
      .post(`/api/v1/driver/trips/${tripId}/route`)
      .set(auth('d1'))
      .send({ ...north(5000), stops: [stopId, `home:${hala}`] })
      .expect(200);
    expect(route.body.route).toBeNull();
    await http().post(`/api/v1/driver/trips/${tripId}/end`).set(auth('d1')).expect(200);
  });

  it('removes a shared stop and keeps its children on the route', async () => {
    await http().delete(`/api/v1/bus/routes/stops/${stopId}`).set(auth('admin')).expect(204);
    const a = await withPlatform(prisma, (tx) =>
      tx.studentBusAssignment.findFirst({ where: { studentId: lina } }),
    );
    expect(a).toMatchObject({ stopId: null });
  });
});
