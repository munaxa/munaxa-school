/**
 * End-to-end tests for the Attendance System against a real PostgreSQL. Emphasis on the
 * mandatory offline-first guarantee: re-syncing the same marks is idempotent (no duplicates),
 * plus QR marking, the dashboard summary, teacher attendance, and RBAC.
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
import { AbsenceAlertWorker } from '../src/attendance/students/absence-alert.worker';
import { StudentAttendanceRepository } from '../src/attendance/students/student-attendance.repository';

const TENANT = 'bbbb2222-bbbb-2222-bbbb-222222222222';
const PASSWORD = 'Sup3rSecret!';
const DATE = '2025-09-07';

describe('Attendance (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  let studentRoleToken: string;
  let sectionId: string;
  let teacherId: string;
  let studentA: { id: string; qrCode: string };
  let studentB: { id: string; qrCode: string };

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
      await tx.tenant.create({ data: { id: TENANT, name: 'att', slug: 'att', status: 'ACTIVE' } });
      await rbac.provisionTenantRoles(tx, TENANT);
      const school = await tx.school.create({
        data: { tenantId: TENANT, nameEn: 'S', nameAr: 'S' },
      });
      const campus = await tx.campus.create({
        data: { tenantId: TENANT, schoolId: school.id, nameEn: 'C', nameAr: 'C' },
      });
      const grade = await tx.grade.create({
        data: { tenantId: TENANT, campusId: campus.id, nameEn: 'G', nameAr: 'G', level: 1 },
      });
      const section = await tx.section.create({
        data: { tenantId: TENANT, gradeId: grade.id, name: 'A' },
      });
      sectionId = section.id;
      const teacher = await tx.teacher.create({
        data: {
          tenantId: TENANT,
          firstNameEn: 'T',
          lastNameEn: 'T',
          firstNameAr: 'ت',
          lastNameAr: 'ت',
        },
      });
      teacherId = teacher.id;

      const admin = await tx.user.create({
        data: {
          tenantId: TENANT,
          email: 'admin@att.example',
          status: 'ACTIVE',
          passwordHash: hash,
          mustChangePassword: false,
        },
      });
      await rbac.assignRole(tx, TENANT, admin.id, RoleKey.SchoolAdmin);
      const limited = await tx.user.create({
        data: {
          tenantId: TENANT,
          email: 'student@att.example',
          status: 'ACTIVE',
          passwordHash: hash,
          mustChangePassword: false,
        },
      });
      await rbac.assignRole(tx, TENANT, limited.id, RoleKey.Student);
    });

    adminToken = await login('admin@att.example');
    studentRoleToken = await login('student@att.example');

    studentA = await createStudent('Lina');
    studentB = await createStudent('Omar');
  });

  afterAll(async () => {
    await withPlatform(prisma, (tx) => tx.tenant.delete({ where: { id: TENANT } }));
    await app.close();
  });

  async function login(email: string): Promise<string> {
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD, tenantSlug: 'att' })
      .expect(200);
    return res.body.accessToken as string;
  }

  async function createStudent(firstNameEn: string): Promise<{ id: string; qrCode: string }> {
    // The Student API is identity-only — placement is year-scoped on the Enrollment (ADR-0001).
    const res = await http()
      .post('/api/v1/students')
      .set(auth(adminToken))
      .send({ firstNameEn, lastNameEn: 'X', firstNameAr: 'س', lastNameAr: 'x' })
      .expect(201);
    // Attendance still reads the deprecated Student.sectionId shim (a Phase-B reader). Populate it
    // directly here — the read-through cache that createEnrollmentRowTx/EnrollmentChange keep in sync.
    await withPlatform(prisma, (tx) =>
      tx.student.update({ where: { id: res.body.id as string }, data: { sectionId } }),
    );
    return { id: res.body.id, qrCode: res.body.qrCode };
  }

  const bulk = (records: Array<{ studentId: string; status: string; clientRef?: string }>) =>
    http()
      .post('/api/v1/attendance/students/bulk')
      .set(auth(adminToken))
      .send({ sectionId, date: DATE, classNumber: 1, records });

  it('marks attendance in bulk', async () => {
    const res = await bulk([
      { studentId: studentA.id, status: 'PRESENT', clientRef: 'c1' },
      { studentId: studentB.id, status: 'ABSENT', clientRef: 'c2' },
    ]).expect(200);
    expect(res.body.marked).toBe(2);
  });

  it('is idempotent on re-sync (no duplicates) and applies updates', async () => {
    // Re-send the SAME marks (offline queue replay) — must not duplicate.
    await bulk([
      { studentId: studentA.id, status: 'PRESENT', clientRef: 'c1' },
      { studentId: studentB.id, status: 'LATE', clientRef: 'c2' }, // B changed ABSENT -> LATE
    ]).expect(200);

    const list = await http()
      .get(`/api/v1/attendance/students?sectionId=${sectionId}&date=${DATE}&classNumber=1`)
      .set(auth(adminToken))
      .expect(200);
    expect(list.body).toHaveLength(2); // still 2 rows, not 4
    const b = list.body.find((r: { studentId: string }) => r.studentId === studentB.id);
    expect(b.status).toBe('LATE');
  });

  it('marks attendance by QR scan', async () => {
    const res = await http()
      .post('/api/v1/attendance/students/qr')
      .set(auth(adminToken))
      .send({ qrCode: studentA.qrCode, date: DATE, classNumber: 2 })
      .expect(200);
    expect(res.body.method).toBe('QR');
    expect(res.body.status).toBe('PRESENT');
  });

  it('produces a dashboard summary', async () => {
    const res = await http()
      .get(`/api/v1/attendance/students/summary?sectionId=${sectionId}&date=${DATE}&classNumber=1`)
      .set(auth(adminToken))
      .expect(200);
    expect(res.body.total).toBe(2);
    expect(res.body.counts.PRESENT).toBe(1);
    expect(res.body.counts.LATE).toBe(1);
  });

  it('returns student attendance history (parent/student view)', async () => {
    const res = await http()
      .get(`/api/v1/attendance/students/${studentA.id}/history`)
      .set(auth(adminToken))
      .expect(200);
    expect(res.body.length).toBeGreaterThanOrEqual(2); // period 1 + QR period 2
  });

  it('records teacher attendance idempotently', async () => {
    await http()
      .post('/api/v1/attendance/teachers')
      .set(auth(adminToken))
      .send({ teacherId, date: DATE, status: 'PRESENT' })
      .expect(200);
    await http()
      .post('/api/v1/attendance/teachers')
      .set(auth(adminToken))
      .send({ teacherId, date: DATE, status: 'LATE' })
      .expect(200);
    const list = await http()
      .get(`/api/v1/attendance/teachers?date=${DATE}`)
      .set(auth(adminToken))
      .expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].status).toBe('LATE');
  });

  it('enforces permissions (Student role cannot mark attendance)', async () => {
    await bulk([{ studentId: studentA.id, status: 'PRESENT' }]);
    await http()
      .post('/api/v1/attendance/students/bulk')
      .set(auth(studentRoleToken))
      .send({
        sectionId,
        date: DATE,
        classNumber: 1,
        records: [{ studentId: studentA.id, status: 'PRESENT' }],
      })
      .expect(403);
  });

  it('lets an attendance marker (Teacher) list their own class and its roster', async () => {
    // Provision a Teacher-role login (holds attendance:create but not section/student manage),
    // linked to a Teacher profile that teaches this section (teachers see only their classes).
    const passwords = app.get(PasswordService);
    const rbac = app.get(RbacService);
    const hash = await passwords.hash(PASSWORD);
    await withPlatform(prisma, async (tx) => {
      const u = await tx.user.create({
        data: {
          tenantId: TENANT,
          email: 'teacher@att.example',
          status: 'ACTIVE',
          passwordHash: hash,
          mustChangePassword: false,
        },
      });
      await rbac.assignRole(tx, TENANT, u.id, RoleKey.Teacher);
      const t = await tx.teacher.create({
        data: {
          tenantId: TENANT,
          userId: u.id,
          firstNameEn: 'Rami',
          lastNameEn: 'K',
          firstNameAr: 'رامي',
          lastNameAr: 'ك',
        },
      });
      await tx.teacherSection.create({ data: { tenantId: TENANT, teacherId: t.id, sectionId } });
    });
    const teacherToken = await login('teacher@att.example');

    const sections = await http().get('/api/v1/sections').set(auth(teacherToken)).expect(200);
    expect(sections.body.map((s: { id: string }) => s.id)).toContain(sectionId);

    const roster = await http()
      .get(`/api/v1/students?sectionId=${sectionId}`)
      .set(auth(teacherToken))
      .expect(200);
    expect(roster.body.length).toBeGreaterThanOrEqual(2);

    // Still cannot CREATE sections or students.
    await http().post('/api/v1/sections').set(auth(teacherToken)).send({}).expect(403);
    await http().post('/api/v1/students').set(auth(teacherToken)).send({}).expect(403);

    // A Student role can do neither.
    await http().get('/api/v1/sections').set(auth(studentRoleToken)).expect(403);
    await http().get('/api/v1/students').set(auth(studentRoleToken)).expect(403);
  });

  describe('absence alert to parents', () => {
    // "Today" is the school's own day; the school here uses the default timezone.
    const today = () =>
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Amman' }).format(new Date());
    const noticesOf = (type: string, userId?: string) =>
      withPlatform(prisma, (tx) =>
        tx.notification.findMany({
          where: { tenantId: TENANT, type, ...(userId ? { userId } : {}) },
          orderBy: { createdAt: 'asc' },
        }),
      );
    const absenceNotices = (userId?: string) => noticesOf('StudentAbsent', userId);
    const mark = (date: string, classNumber: number, studentId: string, status: string) =>
      http()
        .post('/api/v1/attendance/students/bulk')
        .set(auth(adminToken))
        .send({ sectionId, date, classNumber, records: [{ studentId, status }] })
        .expect(200);
    /** End the 10-minute wait of every waiting alert, then run the once-a-minute check. */
    const waitIsOver = async () => {
      await withPlatform(prisma, (tx) =>
        tx.studentAbsenceAlert.updateMany({
          where: { tenantId: TENANT, state: 'WAITING' },
          data: { dueAt: new Date(Date.now() - 1000) },
        }),
      );
      return worker.tick();
    };
    let worker: AbsenceAlertWorker;
    let parentUserB: string;
    let busId: string;

    /** A signed-in parent account linked to the student. */
    async function linkParent(studentId: string, email: string): Promise<string> {
      return withPlatform(prisma, async (tx) => {
        const user = await tx.user.create({
          data: { tenantId: TENANT, email, status: 'ACTIVE', mustChangePassword: false },
        });
        const parent = await tx.parent.create({
          data: {
            tenantId: TENANT,
            userId: user.id,
            firstNameEn: 'Mona',
            lastNameEn: 'S',
            firstNameAr: 'منى',
            lastNameAr: 'س',
          },
        });
        await tx.parentStudent.create({
          data: { tenantId: TENANT, parentId: parent.id, studentId, relation: 'MOTHER' },
        });
        return user.id;
      });
    }

    /** The driver's list: the student got on the bus this morning. */
    const onBus = (studentId: string, eventType: 'BOARD_AM' | 'ARRIVE_SCHOOL' = 'BOARD_AM') =>
      withPlatform(prisma, (tx) =>
        tx.busAttendanceEvent.create({
          data: {
            tenantId: TENANT,
            studentId,
            busId,
            eventType,
            method: 'MANUAL',
            occurredAt: new Date(),
          },
        }),
      );

    beforeAll(async () => {
      worker = app.get(AbsenceAlertWorker);
      parentUserB = await linkParent(studentB.id, 'parent-b@att.example');
      busId = await withPlatform(prisma, async (tx) => {
        const bus = await tx.bus.create({ data: { tenantId: TENANT, plateNumber: '10-1234' } });
        return bus.id;
      });
    });

    it('waits 10 minutes, then tells the parents once', async () => {
      const first = await mark(today(), 1, studentB.id, 'ABSENT');
      expect(first.body).toEqual({ marked: 1, alertsWaiting: 1, parentsToldAtSchool: 0 });

      // Not yet: the wait is not over.
      expect(await worker.tick()).toEqual({ sent: 0, held: 0 });
      expect(await absenceNotices()).toHaveLength(0);

      expect(await waitIsOver()).toEqual({ sent: 1, held: 0 });
      const notices = await absenceNotices();
      expect(notices).toHaveLength(1);
      const notice = notices[0]!;
      expect(notice.userId).toBe(parentUserB);
      expect(notice.titleEn).toBe('Absence alert');
      expect(notice.bodyEn).toContain('Omar X');
      expect(notice.bodyEn).toContain(today());
      expect(notice.bodyAr).toContain('س x');
      expect(notice.data).toMatchObject({ studentId: studentB.id, date: today() });

      // Re-sync, or another class period the same day: never twice.
      for (const classNumber of [1, 3]) {
        const again = await mark(today(), classNumber, studentB.id, 'ABSENT');
        expect(again.body.alertsWaiting).toBe(0);
      }
      expect(await waitIsOver()).toEqual({ sent: 0, held: 0 });
      expect(await absenceNotices()).toHaveLength(1);
    });

    it('tells the parents "at school" once a sent alert is fixed, and alerts again later', async () => {
      // Period 3 is still absent: the child is still marked absent, so nothing is corrected yet.
      const half = await mark(today(), 1, studentB.id, 'PRESENT');
      expect(half.body.parentsToldAtSchool).toBe(0);
      const fixed = await mark(today(), 3, studentB.id, 'LATE');
      expect(fixed.body.parentsToldAtSchool).toBe(1);
      const atSchool = await noticesOf('StudentAtSchool', parentUserB);
      expect(atSchool).toHaveLength(1);
      expect(atSchool[0]!.titleEn).toBe('Your child is at school');
      expect(atSchool[0]!.bodyEn).toContain('Omar X');
      expect(atSchool[0]!.bodyAr).toContain('س x');

      // Fixing it again tells nobody twice.
      const again = await mark(today(), 3, studentB.id, 'PRESENT');
      expect(again.body.parentsToldAtSchool).toBe(0);

      // The child really goes missing later that day: the earlier mistake does not block a new alert.
      const later = await mark(today(), 6, studentB.id, 'ABSENT');
      expect(later.body.alertsWaiting).toBe(1);
      expect(await waitIsOver()).toEqual({ sent: 1, held: 0 });
      expect(await absenceNotices(parentUserB)).toHaveLength(2);
    });

    it('sends nothing when the mark is fixed during the wait', async () => {
      const studentF = await createStudent('Farah');
      const parentF = await linkParent(studentF.id, 'parent-f@att.example');
      expect((await mark(today(), 1, studentF.id, 'ABSENT')).body.alertsWaiting).toBe(1);
      const fixed = await mark(today(), 1, studentF.id, 'PRESENT');
      expect(fixed.body.parentsToldAtSchool).toBe(0);
      expect(await waitIsOver()).toEqual({ sent: 0, held: 0 });
      expect(await absenceNotices(parentF)).toHaveLength(0);
      expect(await noticesOf('StudentAtSchool', parentF)).toHaveLength(0);

      // An excused mark during the wait also stops it (the school knows why the child is away).
      expect((await mark(today(), 2, studentF.id, 'ABSENT')).body.alertsWaiting).toBe(1);
      await mark(today(), 2, studentF.id, 'EXCUSED');
      expect(await waitIsOver()).toEqual({ sent: 0, held: 0 });
      expect(await absenceNotices(parentF)).toHaveLength(0);
    });

    it('holds the alert for the office when the driver had the child on the bus', async () => {
      const studentG = await createStudent('Ghazi');
      const parentG = await linkParent(studentG.id, 'parent-g@att.example');
      await onBus(studentG.id);
      await mark(today(), 1, studentG.id, 'ABSENT');
      expect(await waitIsOver()).toEqual({ sent: 0, held: 1 });
      expect(await absenceNotices(parentG)).toHaveLength(0);

      // The office (the school admin here) is asked to check.
      const asked = await noticesOf('StudentAbsentOnBus');
      expect(asked.length).toBeGreaterThan(0);
      expect(asked.at(-1)!.bodyEn).toContain('Ghazi X');
      expect(asked.at(-1)!.data).toMatchObject({ studentId: studentG.id, date: today() });

      const held = await http()
        .get('/api/v1/attendance/students/absence-alerts/held')
        .set(auth(adminToken))
        .expect(200);
      const row = (held.body as Array<{ id: string; studentId: string; nameEn: string }>).find(
        (r) => r.studentId === studentG.id,
      );
      expect(row).toMatchObject({ nameEn: 'Ghazi X', classEn: 'G A' });

      // Only staff who may set up attendance can see or answer them.
      await http()
        .get('/api/v1/attendance/students/absence-alerts/held')
        .set(auth(studentRoleToken))
        .expect(403);

      // Another absent mark that day does not open a second alert while one is held.
      expect((await mark(today(), 2, studentG.id, 'ABSENT')).body.alertsWaiting).toBe(0);

      // The office could not find the child: the parents are told now.
      const sent = await http()
        .post(`/api/v1/attendance/students/absence-alerts/${row!.id}/send`)
        .set(auth(adminToken))
        .expect(200);
      expect(sent.body).toEqual({ state: 'SENT', parentsNotified: 1 });
      expect(await absenceNotices(parentG)).toHaveLength(1);
      // Answered once only.
      await http()
        .post(`/api/v1/attendance/students/absence-alerts/${row!.id}/send`)
        .set(auth(adminToken))
        .expect(404);
    });

    it('lets the office close a held alert, and a fixed mark cancels one', async () => {
      const studentH = await createStudent('Huda');
      const parentH = await linkParent(studentH.id, 'parent-h@att.example');
      await onBus(studentH.id, 'ARRIVE_SCHOOL');
      await mark(today(), 1, studentH.id, 'ABSENT');
      expect(await waitIsOver()).toEqual({ sent: 0, held: 1 });
      const alert = await withPlatform(prisma, (tx) =>
        tx.studentAbsenceAlert.findFirstOrThrow({ where: { studentId: studentH.id } }),
      );
      const closed = await http()
        .post(`/api/v1/attendance/students/absence-alerts/${alert.id}/dismiss`)
        .set(auth(adminToken))
        .expect(200);
      expect(closed.body).toEqual({ state: 'DISMISSED', parentsNotified: 0 });
      expect(await absenceNotices(parentH)).toHaveLength(0);
      // Closed by the office: the next lesson's absent mark does not ask again...
      expect((await mark(today(), 2, studentH.id, 'ABSENT')).body.alertsWaiting).toBe(0);
      // ...until the child is marked present, after which a real absence alerts again.
      await mark(today(), 1, studentH.id, 'PRESENT');
      await mark(today(), 2, studentH.id, 'PRESENT');
      expect((await mark(today(), 3, studentH.id, 'ABSENT')).body.alertsWaiting).toBe(1);
      await mark(today(), 3, studentH.id, 'PRESENT');

      // A held alert is also closed when the teacher fixes the mark.
      const studentI = await createStudent('Iyad');
      const parentI = await linkParent(studentI.id, 'parent-i@att.example');
      await onBus(studentI.id);
      await mark(today(), 1, studentI.id, 'ABSENT');
      expect(await waitIsOver()).toEqual({ sent: 0, held: 1 });
      await mark(today(), 1, studentI.id, 'PRESENT');
      const after = await withPlatform(prisma, (tx) =>
        tx.studentAbsenceAlert.findFirstOrThrow({ where: { studentId: studentI.id } }),
      );
      expect(after.state).toBe('CANCELLED');
      expect(await absenceNotices(parentI)).toHaveLength(0);
      expect(await noticesOf('StudentAtSchool', parentI)).toHaveLength(0);
    });

    it('tells the parents when nobody in the office can be asked', async () => {
      const studentL = await createStudent('Layla');
      const parentL = await linkParent(studentL.id, 'parent-l@att.example');
      await onBus(studentL.id);
      await mark(today(), 1, studentL.id, 'ABSENT');
      const repo = app.get(StudentAttendanceRepository);
      const spy = jest.spyOn(repo, 'officeUserIds').mockResolvedValueOnce([]);
      try {
        expect(await waitIsOver()).toEqual({ sent: 1, held: 0 });
      } finally {
        spy.mockRestore();
      }
      expect(await absenceNotices(parentL)).toHaveLength(1);
    });

    it("reads the bus list when the wait ends (the driver's Undo counts)", async () => {
      const studentJ = await createStudent('Jana');
      const parentJ = await linkParent(studentJ.id, 'parent-j@att.example');
      const event = await onBus(studentJ.id);
      await mark(today(), 1, studentJ.id, 'ABSENT');
      await withPlatform(prisma, (tx) => tx.busAttendanceEvent.delete({ where: { id: event.id } }));
      expect(await waitIsOver()).toEqual({ sent: 1, held: 0 });
      expect(await absenceNotices(parentJ)).toHaveLength(1);
    });

    it('sends nothing for a past day (back-filling or corrections)', async () => {
      const before = (await absenceNotices()).length;
      const res = await mark('2025-09-08', 1, studentB.id, 'ABSENT');
      expect(res.body.alertsWaiting).toBe(0);
      expect(await waitIsOver()).toEqual({ sent: 0, held: 0 });
      expect(await absenceNotices()).toHaveLength(before);
    });

    it('drops an alert left over from an earlier day instead of sending it late', async () => {
      const studentK = await createStudent('Karim');
      const parentK = await linkParent(studentK.id, 'parent-k@att.example');
      await mark(today(), 1, studentK.id, 'ABSENT');
      // As if the API was off since yesterday: the alert and the mark are from an earlier day.
      const yesterday = new Date(`${today()}T00:00:00.000Z`);
      yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      await withPlatform(prisma, async (tx) => {
        await tx.studentAttendance.updateMany({
          where: { studentId: studentK.id },
          data: { date: yesterday },
        });
        await tx.studentAbsenceAlert.updateMany({
          where: { studentId: studentK.id },
          data: { date: yesterday },
        });
      });
      expect(await waitIsOver()).toEqual({ sent: 0, held: 0 });
      expect(await absenceNotices(parentK)).toHaveLength(0);
    });

    it('waits for a parent account, then tells them (also for a QR mark)', async () => {
      // Lina has no parent account yet: nothing is opened and nothing is used up.
      const none = await mark(today(), 5, studentA.id, 'ABSENT');
      expect(none.body.alertsWaiting).toBe(0);

      const parentUserA = await linkParent(studentA.id, 'parent-a@att.example');
      await http()
        .post('/api/v1/attendance/students/qr')
        .set(auth(adminToken))
        .send({ qrCode: studentA.qrCode, date: today(), classNumber: 6, status: 'ABSENT' })
        .expect(200);
      expect(await waitIsOver()).toEqual({ sent: 1, held: 0 });
      expect(await absenceNotices(parentUserA)).toHaveLength(1);
    });

    it('opens nothing for present, late or excused marks', async () => {
      const studentD = await createStudent('Rami');
      await linkParent(studentD.id, 'parent-d@att.example');
      for (const status of ['PRESENT', 'LATE', 'EXCUSED']) {
        const res = await mark(today(), 1, studentD.id, status);
        expect(res.body.alertsWaiting).toBe(0);
      }
      // The same student marked absent is alerted, so the zeros above are the status rule.
      const absent = await mark(today(), 1, studentD.id, 'ABSENT');
      expect(absent.body.alertsWaiting).toBe(1);
    });

    it('never alerts a family from a mark filed under another class', async () => {
      const studentE = await createStudent('Hadi');
      await linkParent(studentE.id, 'parent-e@att.example');
      await withPlatform(prisma, (tx) =>
        tx.student.update({ where: { id: studentE.id }, data: { sectionId: null } }),
      );
      const res = await mark(today(), 1, studentE.id, 'ABSENT');
      expect(res.body.alertsWaiting).toBe(0);
    });

    it('never messages the family of a student who is no longer enrolled', async () => {
      const studentC = await createStudent('Sami');
      const parentC = await linkParent(studentC.id, 'parent-c@att.example');
      const res1 = await mark(today(), 1, studentC.id, 'ABSENT');
      expect(res1.body.alertsWaiting).toBe(1);
      // Withdrawn during the wait: nothing is sent either.
      await withPlatform(prisma, (tx) =>
        tx.student.update({ where: { id: studentC.id }, data: { status: 'WITHDRAWN' } }),
      );
      await waitIsOver();
      expect(await absenceNotices(parentC)).toHaveLength(0);
      const res2 = await mark(today(), 2, studentC.id, 'ABSENT');
      expect(res2.body.alertsWaiting).toBe(0);
    });
  });
});
