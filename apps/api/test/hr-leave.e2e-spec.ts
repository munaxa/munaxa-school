/**
 * End-to-end tests for HR Phase 4 (staff leave): leave types, balances, requests with weekend-aware
 * working-day counting, multi-level approval, balance deduction/restoration, and RBAC.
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

const TENANT = '44444444-4444-4444-4444-444444444444';
const PASSWORD = 'Sup3rSecret!';

describe('HR staff leave (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  let principalToken: string; // staff-leave:read + approve, NOT manage/request
  let teacherToken: string; // no staff-leave perms
  let employeeId: string;

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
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
        data: { id: TENANT, name: 'hrlv', slug: 'hrlv', status: 'ACTIVE' },
      });
      await rbac.provisionTenantRoles(tx, TENANT);
      for (const [email, role] of [
        ['admin@hrlv.example', RoleKey.SchoolAdmin],
        ['principal@hrlv.example', RoleKey.Principal],
        ['teacher@hrlv.example', RoleKey.Teacher],
      ] as const) {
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
      }
    });

    adminToken = await login('admin@hrlv.example');
    principalToken = await login('principal@hrlv.example');
    teacherToken = await login('teacher@hrlv.example');

    const emp = await http()
      .post('/api/v1/employees')
      .set(auth(adminToken))
      .send({
        firstNameEn: 'Rami',
        lastNameEn: 'Saleh',
        firstNameAr: 'رامي',
        lastNameAr: 'صالح',
        jobTitle: 'Teacher',
      })
      .expect(201);
    employeeId = emp.body.id;
  });

  afterAll(async () => {
    await withPlatform(prisma, (tx) => tx.tenant.deleteMany({ where: { id: TENANT } }));
    await app.close();
  });

  async function login(email: string): Promise<string> {
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD, tenantSlug: 'hrlv' })
      .expect(200);
    return res.body.accessToken as string;
  }

  let annualTypeId: string;
  let twoLevelTypeId: string;

  it('creates leave types and sets a balance', async () => {
    const annual = await http()
      .post('/api/v1/hr/leave-types')
      .set(auth(adminToken))
      .send({ name: 'Annual', paid: true, defaultAnnualDays: 21, approvalLevels: 1 })
      .expect(201);
    annualTypeId = annual.body.id;

    const twoLevel = await http()
      .post('/api/v1/hr/leave-types')
      .set(auth(adminToken))
      .send({ name: 'Special', approvalLevels: 2 })
      .expect(201);
    twoLevelTypeId = twoLevel.body.id;

    await http()
      .post(`/api/v1/employees/${employeeId}/leave-balances`)
      .set(auth(adminToken))
      .send({ leaveTypeId: annualTypeId, year: 2026, entitledDays: 21 })
      .expect(201);
  });

  it('creates a request (weekend-aware) and approves it, deducting the balance', async () => {
    // Sun 2026-03-08 → Thu 2026-03-12 = 5 working days (no weekend inside).
    const req = await http()
      .post(`/api/v1/employees/${employeeId}/leave-requests`)
      .set(auth(adminToken))
      .send({
        leaveTypeId: annualTypeId,
        startDate: '2026-03-08',
        endDate: '2026-03-12',
        reason: 'Trip',
      })
      .expect(201);
    expect(Number(req.body.workingDays)).toBe(5);
    expect(req.body.status).toBe('PENDING');

    const approved = await http()
      .post(`/api/v1/hr/leave-requests/${req.body.id}/approve`)
      .set(auth(principalToken))
      .send({ note: 'OK' })
      .expect(201);
    expect(approved.body.status).toBe('APPROVED');

    const balances = await http()
      .get(`/api/v1/employees/${employeeId}/leave-balances`)
      .set(auth(adminToken))
      .expect(200);
    const annual = balances.body.find(
      (b: { leaveTypeId: string }) => b.leaveTypeId === annualTypeId,
    );
    expect(Number(annual.usedDays)).toBe(5);
  });

  it('honours multi-level approval', async () => {
    const req = await http()
      .post(`/api/v1/employees/${employeeId}/leave-requests`)
      .set(auth(adminToken))
      .send({ leaveTypeId: twoLevelTypeId, startDate: '2026-04-05', endDate: '2026-04-06' })
      .expect(201);
    expect(req.body.requiredLevels).toBe(2);

    // First approval advances the level but stays PENDING.
    const lvl1 = await http()
      .post(`/api/v1/hr/leave-requests/${req.body.id}/approve`)
      .set(auth(adminToken))
      .expect(201);
    expect(lvl1.body.status).toBe('PENDING');
    expect(lvl1.body.currentLevel).toBe(2);

    // Second approval finalises.
    const lvl2 = await http()
      .post(`/api/v1/hr/leave-requests/${req.body.id}/approve`)
      .set(auth(adminToken))
      .expect(201);
    expect(lvl2.body.status).toBe('APPROVED');
  });

  async function usedDays(): Promise<number> {
    const balances = await http()
      .get(`/api/v1/employees/${employeeId}/leave-balances`)
      .set(auth(adminToken))
      .expect(200);
    const annual = balances.body.find(
      (b: { leaveTypeId: string }) => b.leaveTypeId === annualTypeId,
    );
    return annual ? Number(annual.usedDays) : 0;
  }

  it('cancels an approved request and restores the balance', async () => {
    const req = await http()
      .post(`/api/v1/employees/${employeeId}/leave-requests`)
      .set(auth(adminToken))
      .send({ leaveTypeId: annualTypeId, startDate: '2026-05-10', endDate: '2026-05-11' })
      .expect(201);
    const days = Number(req.body.workingDays); // Sun+Mon = 2
    await http()
      .post(`/api/v1/hr/leave-requests/${req.body.id}/approve`)
      .set(auth(adminToken))
      .expect(201);

    const before = await usedDays();
    await http()
      .post(`/api/v1/hr/leave-requests/${req.body.id}/cancel`)
      .set(auth(adminToken))
      .expect(201);
    const after = await usedDays();
    expect(before - after).toBe(days);
  });

  it('rejects a weekend-only range and an inverted range', async () => {
    // Fri+Sat only → 0 working days.
    await http()
      .post(`/api/v1/employees/${employeeId}/leave-requests`)
      .set(auth(adminToken))
      .send({ leaveTypeId: annualTypeId, startDate: '2026-03-06', endDate: '2026-03-07' })
      .expect(400);
    await http()
      .post(`/api/v1/employees/${employeeId}/leave-requests`)
      .set(auth(adminToken))
      .send({ leaveTypeId: annualTypeId, startDate: '2026-03-12', endDate: '2026-03-08' })
      .expect(400);
  });

  // ----- Balance rules (enough days left, holidays, yearly days) -------------
  let yearlyTypeId: string;
  let unpaidTypeId: string;

  async function balanceFor(typeId: string, year: number) {
    const balances = await http()
      .get(`/api/v1/employees/${employeeId}/leave-balances`)
      .set(auth(adminToken))
      .expect(200);
    return balances.body.find(
      (b: { leaveTypeId: string; year: number }) => b.leaveTypeId === typeId && b.year === year,
    );
  }

  it("gives staff a type's yearly days without the office entering them", async () => {
    const yearly = await http()
      .post('/api/v1/hr/leave-types')
      .set(auth(adminToken))
      .send({ name: 'Yearly', paid: true, defaultAnnualDays: 3 })
      .expect(201);
    yearlyTypeId = yearly.body.id;

    const thisYear = new Date().getUTCFullYear();
    const balance = await balanceFor(yearlyTypeId, thisYear);
    expect(Number(balance.entitledDays)).toBe(3);
    expect(Number(balance.usedDays)).toBe(0);
  });

  it('blocks a request when not enough days are left, counting pending requests', async () => {
    // 2030: Sun 6 Jan -> Wed 9 Jan = 4 working days, more than the 3 yearly days.
    const tooLong = await http()
      .post(`/api/v1/employees/${employeeId}/leave-requests`)
      .set(auth(adminToken))
      .send({ leaveTypeId: yearlyTypeId, startDate: '2030-01-06', endDate: '2030-01-09' })
      .expect(400);
    expect(tooLong.body.message).toContain('Not enough leave days left');

    // The 2030 balance was given from the yearly days on the way.
    expect(Number((await balanceFor(yearlyTypeId, 2030)).entitledDays)).toBe(3);

    // 2 days fit; a second pending 2-day request does not (only 1 left after the first).
    const first = await http()
      .post(`/api/v1/employees/${employeeId}/leave-requests`)
      .set(auth(adminToken))
      .send({ leaveTypeId: yearlyTypeId, startDate: '2030-01-13', endDate: '2030-01-14' })
      .expect(201);
    await http()
      .post(`/api/v1/employees/${employeeId}/leave-requests`)
      .set(auth(adminToken))
      .send({ leaveTypeId: yearlyTypeId, startDate: '2030-01-20', endDate: '2030-01-21' })
      .expect(400);

    await http()
      .post(`/api/v1/hr/leave-requests/${first.body.id}/approve`)
      .set(auth(adminToken))
      .expect(201);
    const after = await balanceFor(yearlyTypeId, 2030);
    expect(Number(after.entitledDays)).toBe(3);
    expect(Number(after.usedDays)).toBe(2);
  });

  it('checks again on final approval if the balance went down meanwhile', async () => {
    const req = await http()
      .post(`/api/v1/employees/${employeeId}/leave-requests`)
      .set(auth(adminToken))
      .send({ leaveTypeId: yearlyTypeId, startDate: '2030-02-03', endDate: '2030-02-03' })
      .expect(201);
    // The office lowers the 2030 entitlement to what is already used.
    await http()
      .post(`/api/v1/employees/${employeeId}/leave-balances`)
      .set(auth(adminToken))
      .send({ leaveTypeId: yearlyTypeId, year: 2030, entitledDays: 2 })
      .expect(201);
    await http()
      .post(`/api/v1/hr/leave-requests/${req.body.id}/approve`)
      .set(auth(adminToken))
      .expect(400);
    expect(Number((await balanceFor(yearlyTypeId, 2030)).usedDays)).toBe(2);
  });

  it('keeps a balance the office set by hand', async () => {
    await http()
      .post(`/api/v1/employees/${employeeId}/leave-balances`)
      .set(auth(adminToken))
      .send({ leaveTypeId: yearlyTypeId, year: 2031, entitledDays: 10 })
      .expect(201);
    // Sun 5 Jan 2031 -> Thu 9 Jan = 5 working days: fits the 10 set by hand, not the 3 yearly days.
    await http()
      .post(`/api/v1/employees/${employeeId}/leave-requests`)
      .set(auth(adminToken))
      .send({ leaveTypeId: yearlyTypeId, startDate: '2031-01-05', endDate: '2031-01-09' })
      .expect(201);
    expect(Number((await balanceFor(yearlyTypeId, 2031)).entitledDays)).toBe(10);
  });

  it('never blocks unpaid leave for lack of balance', async () => {
    const unpaid = await http()
      .post('/api/v1/hr/leave-types')
      .set(auth(adminToken))
      .send({ name: 'Unpaid', paid: false })
      .expect(201);
    unpaidTypeId = unpaid.body.id;
    const req = await http()
      .post(`/api/v1/employees/${employeeId}/leave-requests`)
      .set(auth(adminToken))
      .send({ leaveTypeId: unpaidTypeId, startDate: '2030-03-03', endDate: '2030-03-14' })
      .expect(201);
    expect(Number(req.body.workingDays)).toBe(10);
    await http()
      .post(`/api/v1/hr/leave-requests/${req.body.id}/approve`)
      .set(auth(adminToken))
      .expect(201);
  });

  it('does not take a school holiday inside the leave off the balance', async () => {
    // School-wide holiday on Tue 2030-04-09.
    await withPlatform(prisma, (tx) =>
      tx.scheduleException.create({
        data: { tenantId: TENANT, date: new Date('2030-04-09'), type: 'HOLIDAY' },
      }),
    );
    // Sun 7 -> Wed 10 Apr 2030 = 4 weekdays, 1 of them the holiday -> 3 days.
    const req = await http()
      .post(`/api/v1/employees/${employeeId}/leave-requests`)
      .set(auth(adminToken))
      .send({ leaveTypeId: unpaidTypeId, startDate: '2030-04-07', endDate: '2030-04-10' })
      .expect(201);
    expect(Number(req.body.workingDays)).toBe(3);
  });

  it('gives days back only once when an approved leave is cancelled twice at the same time', async () => {
    // Sun 7 + Mon 8 Jun 2026 = 2 days.
    const req = await http()
      .post(`/api/v1/employees/${employeeId}/leave-requests`)
      .set(auth(adminToken))
      .send({ leaveTypeId: annualTypeId, startDate: '2026-06-07', endDate: '2026-06-08' })
      .expect(201);
    await http()
      .post(`/api/v1/hr/leave-requests/${req.body.id}/approve`)
      .set(auth(adminToken))
      .expect(201);
    const before = await usedDays();

    const results = await Promise.all(
      [0, 1].map(() =>
        http().post(`/api/v1/hr/leave-requests/${req.body.id}/cancel`).set(auth(adminToken)),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    expect(before - (await usedDays())).toBe(2);
  });

  it('takes days only once when the last approval is sent twice at the same time', async () => {
    // Sun 21 + Mon 22 Jun 2026 = 2 days.
    const req = await http()
      .post(`/api/v1/employees/${employeeId}/leave-requests`)
      .set(auth(adminToken))
      .send({ leaveTypeId: annualTypeId, startDate: '2026-06-21', endDate: '2026-06-22' })
      .expect(201);
    const before = await usedDays();

    const results = await Promise.all([
      http().post(`/api/v1/hr/leave-requests/${req.body.id}/approve`).set(auth(adminToken)),
      http().post(`/api/v1/hr/leave-requests/${req.body.id}/approve`).set(auth(principalToken)),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    expect((await usedDays()) - before).toBe(2);
  });

  it('enforces RBAC', async () => {
    // A Teacher holds no staff-leave permissions.
    await http().get('/api/v1/hr/leave-types').set(auth(teacherToken)).expect(403);
    // Principal can read/approve but not manage leave types.
    await http()
      .post('/api/v1/hr/leave-types')
      .set(auth(principalToken))
      .send({ name: 'Nope' })
      .expect(403);
    await http().get('/api/v1/hr/leave-types').set(auth(principalToken)).expect(200);
  });
});
