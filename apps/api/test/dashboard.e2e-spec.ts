/**
 * End-to-end test for the admin dashboard overview aggregate (KPIs + recent activity + RBAC).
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

const TENANT = 'da58b0a4-7777-4777-8777-777777777777';
const PASSWORD = 'Sup3rSecret!';

describe('Dashboard overview (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  let studentToken: string; // no report:read
  let teacherToken: string; // report:read, no audit:read
  let parentToken: string; // finance:read and attendance:read for their own children only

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
        data: { id: TENANT, name: 'dash', slug: 'dash', status: 'ACTIVE' },
      });
      await rbac.provisionTenantRoles(tx, TENANT);
      const student = await tx.student.create({
        data: {
          tenantId: TENANT,
          firstNameEn: 'D',
          lastNameEn: 'S',
          firstNameAr: 'د',
          lastNameAr: 'س',
          qrCode: `QR-${TENANT}`,
        },
      });
      const dashAccount = await tx.studentFinancialAccount.create({
        data: { tenantId: TENANT, studentId: student.id },
      });
      const dashCharge = await tx.charge.create({
        data: {
          tenantId: TENANT,
          accountId: dashAccount.id,
          studentId: student.id,
          description: 'Tuition',
          amount: '1000.000',
          status: 'PENDING',
        },
      });
      await tx.installment.create({
        data: { tenantId: TENANT, chargeId: dashCharge.id, seq: 1, amount: '1000.000' },
      });
      const mk = async (email: string, role: RoleKey) => {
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
      };
      await mk('admin@dash.example', RoleKey.SchoolAdmin);
      await mk('student@dash.example', RoleKey.Student);
      await mk('teacher@dash.example', RoleKey.Teacher);
      await mk('parent@dash.example', RoleKey.Parent);
    });

    adminToken = await login('admin@dash.example');
    studentToken = await login('student@dash.example');
    teacherToken = await login('teacher@dash.example');
    parentToken = await login('parent@dash.example');
  });

  afterAll(async () => {
    await withPlatform(prisma, (tx) => tx.tenant.delete({ where: { id: TENANT } }));
    await app.close();
  });

  async function login(email: string): Promise<string> {
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD, tenantSlug: 'dash' })
      .expect(200);
    return res.body.accessToken as string;
  }

  it('returns tenant KPIs for an admin', async () => {
    const res = await http().get('/api/v1/dashboard/overview').set(auth(adminToken)).expect(200);
    expect(res.body.students).toBeGreaterThanOrEqual(1);
    expect(res.body.finance.billed).toBe('1000.000');
    expect(res.body.finance.outstanding).toBe('1000.000');
    expect(res.body.attendanceToday).toHaveProperty('present');
    expect(Array.isArray(res.body.recentActivity)).toBe(true);
    expect(res.body.einvoice).toHaveProperty('pending');
  });

  it('shows the audit feed only to those who may read the audit log (walkthrough H-7)', async () => {
    const admin = await http().get('/api/v1/dashboard/overview').set(auth(adminToken)).expect(200);
    // The admin's own sign-in is in the feed.
    expect(admin.body.recentActivity.length).toBeGreaterThan(0);
    const teacher = await http()
      .get('/api/v1/dashboard/overview')
      .set(auth(teacherToken))
      .expect(200);
    expect(teacher.body.recentActivity).toEqual([]);
  });

  it('gives /auth/me the names the portal shows (walkthrough M-2)', async () => {
    const me = await http().get('/api/v1/auth/me').set(auth(teacherToken)).expect(200);
    expect(me.body.profile).toMatchObject({
      email: 'teacher@dash.example',
      schoolName: expect.any(String),
      roles: [expect.objectContaining({ key: 'Teacher' })],
    });
  });

  it('blocks a role without report:read', async () => {
    await http().get('/api/v1/dashboard/overview').set(auth(studentToken)).expect(403);
  });

  describe('Today desk', () => {
    it('gives an admin the day: date, lines to do, students and the school day', async () => {
      const res = await http().get('/api/v1/dashboard/today').set(auth(adminToken)).expect(200);
      expect(res.body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(res.body.timeZone).toEqual(expect.any(String));
      expect(Array.isArray(res.body.tasks)).toBe(true);
      expect(res.body.studentsToday).toMatchObject({ students: expect.any(Number) });
      // Bus tracking is not switched on for this school, so no bus line or bus figures (review L-2).
      expect(res.body.busesToday).toBeNull();
    });

    it('keeps school-wide attendance from a teacher, whose attendance is their own classes', async () => {
      const res = await http().get('/api/v1/dashboard/today').set(auth(teacherToken)).expect(200);
      expect(res.body.studentsToday).toBeNull();
      expect(
        (res.body.tasks as Array<{ kind: string }>).some((t) => t.kind === 'absentStudents'),
      ).toBe(false);
      expect((res.body.tasks as Array<{ kind: string }>).some((t) => t.kind === 'lateFees')).toBe(
        false,
      );
    });

    it('gives a parent nothing school-wide: no late fees, no attendance (review M-1)', async () => {
      // Parents hold finance:read and attendance:read (for their children), so they get in.
      const res = await http().get('/api/v1/dashboard/today').set(auth(parentToken)).expect(200);
      expect(res.body.studentsToday).toBeNull();
      const kinds = (res.body.tasks as Array<{ kind: string }>).map((t) => t.kind);
      expect(kinds).not.toContain('lateFees');
      expect(kinds).not.toContain('absentStudents');
    });

    it('refuses a role that may open none of its lines', async () => {
      await http().get('/api/v1/dashboard/today').set(auth(studentToken)).expect(403);
    });
  });
});
