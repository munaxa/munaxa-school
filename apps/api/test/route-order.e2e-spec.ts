/**
 * End-to-end tests for "Draw best route" (owner, 27 Dec 2026) against a real PostgreSQL with RLS:
 * the office marks the school, saves an order for a route's stops and homes, and the driver
 * follows it; a child added later is placed automatically and the office sees that the route
 * changed. Amazon is off in tests, so drawing answers 503 and nothing is asked of it.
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

const TENANT = 'c5c5c5c5-7777-4777-8777-c5c5c5c5c5c5';
const PASSWORD = 'Sup3rSecret!';
const HOME = { lat: 31.95, lng: 35.91 };
/** About `m` metres north of HOME. */
const north = (m: number) => ({ lat: HOME.lat + m / 111_195, lng: HOME.lng });

describe('Route order (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const tokens: Record<string, string> = {};
  let routeId: string;
  let stopId: string;
  let hala: string;
  let omar: string;
  let sami: string;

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
        data: { id: TENANT, name: 'order', slug: 'bus-order', status: 'ACTIVE' },
      });
      await rbac.provisionTenantRoles(tx, TENANT);
      const school = await tx.school.create({
        data: { tenantId: TENANT, nameEn: 'Order School', nameAr: 'مدرسة' },
      });
      await tx.campus.create({
        data: {
          tenantId: TENANT,
          schoolId: school.id,
          nameEn: 'Main',
          nameAr: 'الرئيسي',
          isMain: true,
        },
      });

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
      const mkStudent = (name: string) =>
        tx.student.create({
          data: {
            tenantId: TENANT,
            firstNameEn: name,
            lastNameEn: 'Rider',
            firstNameAr: 'طالب',
            lastNameAr: 'الحافلة',
            qrCode: `bus-order-${name}`,
          },
        });
      const mkHome = (studentId: string, at: { lat: number; lng: number }) =>
        tx.studentHomeLocation.create({
          data: {
            tenantId: TENANT,
            studentId,
            ...at,
            anchorLat: at.lat,
            anchorLng: at.lng,
            confirmedAt: new Date(),
            source: 'OFFICE',
          },
        });

      await mkUser('admin@order.example', RoleKey.SchoolAdmin);
      await mkUser('sup@order.example', RoleKey.BusSupervisor);
      const du = await mkUser('d1@order.example', RoleKey.BusDriver);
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
      const route = await tx.busRoute.create({ data: { tenantId: TENANT, name: 'North' } });
      routeId = route.id;
      stopId = (
        await tx.busStop.create({
          data: { tenantId: TENANT, routeId, name: 'Square', sequence: 1, ...north(3000) },
        })
      ).id;
      await tx.bus.create({
        data: { tenantId: TENANT, routeId, plateNumber: 'O-1', driverId: driver.id },
      });
      hala = (await mkStudent('Hala')).id;
      omar = (await mkStudent('Omar')).id;
      sami = (await mkStudent('Sami')).id;
      await mkHome(hala, north(5000));
      await mkHome(omar, north(1000));
      await tx.studentBusAssignment.createMany({
        data: [
          { tenantId: TENANT, studentId: hala, routeId },
          { tenantId: TENANT, studentId: omar, routeId },
        ],
      });
      await tx.featureFlag.create({
        data: { tenantId: TENANT, key: 'bus_tracking', enabled: true },
      });
    });

    const login = async (who: string, email: string) => {
      const res = await http()
        .post('/api/v1/auth/login')
        .send({ email, password: PASSWORD, tenantSlug: 'bus-order' })
        .expect(200);
      tokens[who] = res.body.accessToken as string;
    };
    await login('admin', 'admin@order.example');
    await login('d1', 'd1@order.example');
    await login('sup', 'sup@order.example');
  });

  afterAll(async () => {
    await withPlatform(prisma, (tx) => tx.tenant.deleteMany({ where: { id: TENANT } }));
    await app.close();
  });

  const driverStops = async () => {
    const res = await http().get('/api/v1/driver/me').set(auth('d1')).expect(200);
    return (res.body.buses[0].route.stops as { id: string }[]).map((s) => s.id);
  };
  const url = (suffix = '') => `/api/v1/bus/routes/${routeId}/order${suffix}`;

  it('shows the order to office roles only', async () => {
    await http().get(url()).set(auth('sup')).expect(403);
    await http().get(url()).set(auth('d1')).expect(403);
    await http().put(url()).set(auth('d1')).send({ keys: [] }).expect(403);
    await http().put('/api/v1/bus/school-location').set(auth('sup')).send(HOME).expect(403);
  });

  it('starts with the nearest-stop order and no school', async () => {
    const res = await http().get(url()).set(auth('admin')).expect(200);
    expect(res.body.school).toBeNull();
    expect(res.body.planner).toBe(false);
    expect(res.body.saved).toBeNull();
    expect(res.body.entries.map((e: { key: string }) => e.key)).toEqual([
      stopId,
      `home:${omar}`,
      `home:${hala}`,
    ]);
  });

  it('lets the office mark the school', async () => {
    const res = await http()
      .put('/api/v1/bus/school-location')
      .set(auth('admin'))
      .send(HOME)
      .expect(200);
    expect(res.body.school).toEqual(HOME);
    const got = await http().get(url()).set(auth('admin')).expect(200);
    expect(got.body.school).toEqual(HOME);
  });

  it('asks nothing of Amazon while drawing is switched off', async () => {
    await http().post(url('/draw')).set(auth('admin')).expect(503);
  });

  it('saves the office order and the driver follows it', async () => {
    const keys = [`home:${hala}`, stopId, `home:${omar}`];
    const res = await http().put(url()).set(auth('admin')).send({ keys }).expect(200);
    expect(res.body.entries.map((e: { key: string }) => e.key)).toEqual(keys);
    expect(res.body.saved.changes).toEqual({ added: [], removed: 0, moved: [] });
    expect(await driverStops()).toEqual(keys);
  });

  it('refuses an order that is not exactly the route', async () => {
    await http()
      .put(url())
      .set(auth('admin'))
      .send({ keys: [stopId] })
      .expect(409);
    await http()
      .put(url())
      .set(auth('admin'))
      .send({ keys: [stopId, `home:${hala}`, `home:${omar}`, `home:${sami}`] })
      .expect(409);
  });

  it('keeps no road line, and shows a stop placed again as a change', async () => {
    const before = await http().get(url()).set(auth('admin')).expect(200);
    expect(before.body.saved).not.toHaveProperty('path');
    const row = await withPlatform(prisma, (tx) =>
      tx.busRouteOrder.findFirst({ where: { routeId } }),
    );
    const placed = await withPlatform(prisma, (tx) =>
      tx.busStop.findFirstOrThrow({ where: { id: stopId }, select: { lat: true, lng: true } }),
    );
    expect(row).not.toHaveProperty('path');
    expect(row).not.toHaveProperty('draftPath');
    await http()
      .patch(`/api/v1/bus/routes/stops/${stopId}/location`)
      .set(auth('admin'))
      .send(north(3000))
      .expect(200);
    const after = await http().get(url()).set(auth('admin')).expect(200);
    expect(after.body.saved.changes.moved.map((e: { key: string }) => e.key)).toEqual([stopId]);
    expect(after.body.saved.distanceMetres).toBeNull();
    // Put it back, so the later orders stay as they were.
    await http()
      .patch(`/api/v1/bus/routes/stops/${stopId}/location`)
      .set(auth('admin'))
      .send({ lat: placed.lat, lng: placed.lng })
      .expect(200);
  });

  it('places a child added later and tells the office the route changed', async () => {
    await withPlatform(prisma, async (tx) => {
      await tx.studentHomeLocation.create({
        data: {
          tenantId: TENANT,
          studentId: sami,
          ...north(4000),
          anchorLat: north(4000).lat,
          anchorLng: north(4000).lng,
          confirmedAt: new Date(),
          source: 'OFFICE',
        },
      });
      await tx.studentBusAssignment.create({
        data: { tenantId: TENANT, studentId: sami, routeId },
      });
    });
    expect(await driverStops()).toEqual([`home:${hala}`, `home:${sami}`, stopId, `home:${omar}`]);
    const res = await http().get(url()).set(auth('admin')).expect(200);
    expect(res.body.saved.changes.added.map((e: { key: string }) => e.key)).toEqual([
      `home:${sami}`,
    ]);
  });

  it('goes back to the nearest-stop order when the office clears it', async () => {
    await http().delete(url()).set(auth('admin')).expect(200);
    // Homes after the stop at 3 km, nearest first: Sami (4 km), Hala (5 km), then Omar (1 km).
    expect(await driverStops()).toEqual([stopId, `home:${sami}`, `home:${hala}`, `home:${omar}`]);
  });
});
