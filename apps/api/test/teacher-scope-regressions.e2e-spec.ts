/**
 * Regression tests for the teacher app security review (2026-11-29): H-1 reports, H-2 behavior,
 * H-3 class messages, M-1 parent/student reach, M-2 presence/transport/timeline/cards, M-3 shared
 * homework, M-4 shared grades, M-5 teacher attendance, L-1 ended timetables. Built from the
 * reviewer's probes, which all returned the leaking result before the fix.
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

const TENANT = '7eac4e70-0000-4000-8000-00000000e2e8';
const SLUG = 'teacher-review-e2e';
const PASSWORD = 'Sup3rSecret!';

describe('Teacher scope regressions (review 2026-11-29)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  let teacherAToken: string;
  let teacherBToken: string;
  let parentToken: string;
  let studentToken: string;

  let semesterId: string;
  let sectionA: string;
  let sectionB: string;
  let sectionC: string;
  let studentA: string;
  let studentB: string;
  let teacherAId: string;
  let teacherBId: string;

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const login = async (email: string) =>
    (
      await http()
        .post('/api/v1/auth/login')
        .send({ email, password: PASSWORD, tenantSlug: SLUG })
        .expect(200)
    ).body.accessToken as string;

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

    const users = await withPlatform(prisma, async (tx) => {
      await tx.tenant.deleteMany({ where: { id: TENANT } });
      await tx.tenant.create({ data: { id: TENANT, name: SLUG, slug: SLUG, status: 'ACTIVE' } });
      await rbac.provisionTenantRoles(tx, TENANT);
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
        return u.id;
      };
      return {
        admin: await mk('admin@teacher-review.example', RoleKey.SchoolAdmin),
        teacherA: await mk('a@teacher-review.example', RoleKey.Teacher),
        teacherB: await mk('b@teacher-review.example', RoleKey.Teacher),
        parent: await mk('parent@teacher-review.example', RoleKey.Parent),
        studentUser: await mk('student@teacher-review.example', RoleKey.Student),
        secretary: await mk('secretary@teacher-review.example', RoleKey.Secretary),
      };
    });

    adminToken = await login('admin@teacher-review.example');
    teacherAToken = await login('a@teacher-review.example');
    teacherBToken = await login('b@teacher-review.example');
    parentToken = await login('parent@teacher-review.example');
    studentToken = await login('student@teacher-review.example');

    const school = await http()
      .post('/api/v1/schools')
      .set(auth(adminToken))
      .send({ nameEn: 'Amman School', nameAr: 'مدرسة عمان', timezone: 'Asia/Amman' })
      .expect(201);
    const campus = await http()
      .post('/api/v1/campuses')
      .set(auth(adminToken))
      .send({ schoolId: school.body.id, nameEn: 'Main', nameAr: 'الرئيسي', isMain: true })
      .expect(201);
    const year = await http()
      .post('/api/v1/academic-years')
      .set(auth(adminToken))
      .send({
        campusId: campus.body.id,
        name: '2026/2027',
        startDate: '2020-09-01',
        endDate: '2035-06-30',
        isCurrent: true,
      })
      .expect(201);
    semesterId = (
      await http()
        .post('/api/v1/semesters')
        .set(auth(adminToken))
        .send({
          academicYearId: year.body.id,
          name: 'Full Year',
          sequence: 1,
          startDate: '2020-09-01',
          endDate: '2035-06-30',
        })
        .expect(201)
    ).body.id;
    const grade = await http()
      .post('/api/v1/grades')
      .set(auth(adminToken))
      .send({ campusId: campus.body.id, nameEn: 'Grade 5', nameAr: 'الخامس', level: 5 })
      .expect(201);
    const section = async (name: string) =>
      (
        await http()
          .post('/api/v1/sections')
          .set(auth(adminToken))
          .send({ gradeId: grade.body.id, name })
          .expect(201)
      ).body.id as string;
    sectionA = await section('A');
    sectionB = await section('B');
    sectionC = await section('C');

    await withPlatform(prisma, async (tx) => {
      const mkStudent = (sectionId: string, first: string, userId?: string) =>
        tx.student.create({
          data: {
            tenantId: TENANT,
            sectionId,
            userId: userId ?? null,
            firstNameEn: first,
            lastNameEn: 'S',
            firstNameAr: first,
            lastNameAr: 'س',
            qrCode: `qr-${TENANT}-${first}`,
          },
        });
      studentA = (await mkStudent(sectionA, 'Lina', users.studentUser)).id;
      studentB = (await mkStudent(sectionB, 'Omar')).id;
      const parent = await tx.parent.create({
        data: {
          tenantId: TENANT,
          userId: users.parent,
          firstNameEn: 'Mona',
          lastNameEn: 'S',
          firstNameAr: 'منى',
          lastNameAr: 'س',
        },
      });
      await tx.parentStudent.create({
        data: {
          tenantId: TENANT,
          parentId: parent.id,
          studentId: studentA,
          relation: 'MOTHER',
          isPrimary: true,
        },
      });
      const mkTeacher = (userId: string, first: string) =>
        tx.teacher.create({
          data: {
            tenantId: TENANT,
            userId,
            firstNameEn: first,
            lastNameEn: 'T',
            firstNameAr: first,
            lastNameAr: 'ت',
          },
        });
      const tA = await mkTeacher(users.teacherA, 'Ahmed');
      const tB = await mkTeacher(users.teacherB, 'Basma');
      teacherAId = tA.id;
      teacherBId = tB.id;
      // Teacher B is also a parent of student A (class A, which B does not teach), and the
      // secretary is too, but without the Parent role (review L-4, L-5).
      const parentRole = await tx.role.findFirstOrThrow({
        where: { tenantId: TENANT, key: 'Parent' },
      });
      await tx.userRole.create({
        data: { tenantId: TENANT, userId: users.teacherB, roleId: parentRole.id },
      });
      for (const [userId, first] of [
        [users.teacherB, 'Basma'],
        [users.secretary, 'Sara'],
      ] as const) {
        const p = await tx.parent.create({
          data: {
            tenantId: TENANT,
            userId,
            firstNameEn: first,
            lastNameEn: 'P',
            firstNameAr: first,
            lastNameAr: 'ب',
          },
        });
        await tx.parentStudent.create({
          data: { tenantId: TENANT, parentId: p.id, studentId: studentA, relation: 'OTHER' },
        });
      }
      await tx.teacherSection.create({
        data: { tenantId: TENANT, teacherId: tA.id, sectionId: sectionA, subject: 'Mathematics' },
      });
      await tx.teacherSection.create({
        data: { tenantId: TENANT, teacherId: tB.id, sectionId: sectionB, subject: null },
      });
    });

    // Teacher A also teaches Science in class C, but only through the published timetable.
    const sci = await http()
      .post('/api/v1/subjects')
      .set(auth(adminToken))
      .send({ nameEn: 'Science', nameAr: 'علوم', code: 'SCI' })
      .expect(201);
    const plan = await http()
      .post('/api/v1/schedule/plans')
      .set(auth(adminToken))
      .send({ semesterId, name: 'Plan' })
      .expect(201);
    for (const dayOfWeek of ['SUN', 'MON', 'TUE', 'WED', 'THU']) {
      await http()
        .post(`/api/v1/schedule/plans/${plan.body.id}/classes`)
        .set(auth(adminToken))
        .send({
          sectionId: sectionC,
          dayOfWeek,
          classNumber: 1,
          startTime: '08:00',
          endTime: '08:45',
          subjectId: sci.body.id,
          teacherId: teacherAId,
        })
        .expect(201);
    }
    await http()
      .post(`/api/v1/schedule/plans/${plan.body.id}/publish`)
      .set(auth(adminToken))
      .expect(200);
  });

  afterAll(async () => {
    await withPlatform(prisma, (tx) => tx.tenant.deleteMany({ where: { id: TENANT } }));
    await app.close();
  });

  const hasClassB = (b: unknown) => JSON.stringify(b).includes(studentB);

  it("H-1: reports cover only the teacher's own students; financial is refused", async () => {
    for (const kind of ['academic', 'behavior', 'attendance']) {
      const r = await http().get(`/api/v1/reports/${kind}`).set(auth(teacherAToken)).expect(200);
      expect(hasClassB(r.body)).toBe(false);
      expect(JSON.stringify(r.body)).toContain(studentA);
    }
    await http().get('/api/v1/reports/financial').set(auth(teacherAToken)).expect(403);
    // School-wide staff keep the full view.
    const all = await http().get('/api/v1/reports/attendance').set(auth(adminToken)).expect(200);
    expect(hasClassB(all.body)).toBe(true);
    await http().get('/api/v1/reports/financial').set(auth(adminToken)).expect(200);
  });

  it("H-2: behavior notes only for students in the teacher's classes", async () => {
    await http()
      .post('/api/v1/behavior')
      .set(auth(teacherAToken))
      .send({ studentId: studentB, type: 'NEGATIVE', title: 'probe', date: '2026-11-29' })
      .expect(403);
    await http().get(`/api/v1/behavior?studentId=${studentB}`).set(auth(teacherAToken)).expect(403);

    const byB = await http()
      .post('/api/v1/behavior')
      .set(auth(teacherBToken))
      .send({ studentId: studentB, type: 'POSITIVE', title: 'Helpful', date: '2026-11-29' })
      .expect(201);
    await http().delete(`/api/v1/behavior/${byB.body.id}`).set(auth(teacherAToken)).expect(403);

    const own = await http()
      .post('/api/v1/behavior')
      .set(auth(teacherAToken))
      .send({ studentId: studentA, type: 'POSITIVE', title: 'Great work', date: '2026-11-29' })
      .expect(201);
    // Another teacher's note in the same class cannot be deleted; an admin's neither.
    const byAdmin = await http()
      .post('/api/v1/behavior')
      .set(auth(adminToken))
      .send({ studentId: studentA, type: 'NEGATIVE', title: 'Late', date: '2026-11-29' })
      .expect(201);
    await http().delete(`/api/v1/behavior/${byAdmin.body.id}`).set(auth(teacherAToken)).expect(403);
    await http().delete(`/api/v1/behavior/${own.body.id}`).set(auth(teacherAToken)).expect(204);
  });

  it("H-3: class messages reach only that class's teachers, families and students", async () => {
    await http()
      .post('/api/v1/teacher/messages')
      .set(auth(teacherBToken))
      .send({ sectionId: sectionB, title: 'Class B only', body: 'private to class B' })
      .expect(201);
    await http()
      .post('/api/v1/teacher/messages')
      .set(auth(teacherAToken))
      .send({ sectionId: sectionA, title: 'Class A trip', body: 'for class A' })
      .expect(201);
    await http()
      .post('/api/v1/announcements')
      .set(auth(adminToken))
      .send({ title: 'Staff meeting', body: 'teachers only', audience: 'TEACHERS' })
      .expect(201);
    await http()
      .post('/api/v1/announcements')
      .set(auth(adminToken))
      .send({ title: 'Holiday', body: 'everyone', audience: 'ALL' })
      .expect(201);

    const titles = async (token: string) =>
      (
        (await http().get('/api/v1/announcements').set(auth(token)).expect(200)).body as Array<{
          title: string;
        }>
      ).map((a) => a.title);

    const parent = await titles(parentToken);
    expect(parent).toEqual(expect.arrayContaining(['Class A trip', 'Holiday']));
    expect(parent).not.toContain('Class B only');
    expect(parent).not.toContain('Staff meeting');

    const student = await titles(studentToken);
    expect(student).toEqual(expect.arrayContaining(['Class A trip', 'Holiday']));
    expect(student).not.toContain('Class B only');

    const teacherA = await titles(teacherAToken);
    expect(teacherA).toEqual(expect.arrayContaining(['Class A trip', 'Staff meeting', 'Holiday']));
    expect(teacherA).not.toContain('Class B only');

    const teacherB = await titles(teacherBToken);
    expect(teacherB).toContain('Class B only');
    // Teacher B is also a parent of a class-A student, so they get that class's messages too.
    expect(teacherB).toContain('Class A trip');

    const admin = await titles(adminToken);
    expect(admin).toEqual(expect.arrayContaining(['Class A trip', 'Class B only']));
  });

  it('M-1: parents and students reach only their own child / themselves', async () => {
    await http()
      .post('/api/v1/grade-records')
      .set(auth(adminToken))
      .send({
        studentId: studentB,
        subject: 'Mathematics',
        assessment: 'Quiz',
        score: 3,
        maxScore: 10,
      })
      .expect(201);
    for (const token of [parentToken, studentToken]) {
      await http().get(`/api/v1/grade-records?studentId=${studentB}`).set(auth(token)).expect(403);
      await http()
        .get(`/api/v1/attendance/students/${studentB}/history`)
        .set(auth(token))
        .expect(403);
      await http().get(`/api/v1/behavior?studentId=${studentB}`).set(auth(token)).expect(403);
      await http().get(`/api/v1/homework?sectionId=${sectionB}`).set(auth(token)).expect(403);
      // Their own child / themselves stays open.
      await http().get(`/api/v1/grade-records?studentId=${studentA}`).set(auth(token)).expect(200);
      await http().get(`/api/v1/homework?sectionId=${sectionA}`).set(auth(token)).expect(200);
    }
    // Behaviour notes and attendance are for parents only (owner, 26 Dec 2026).
    await http().get(`/api/v1/behavior?studentId=${studentA}`).set(auth(parentToken)).expect(200);
    await http().get(`/api/v1/behavior?studentId=${studentA}`).set(auth(studentToken)).expect(403);
    await http()
      .get(`/api/v1/attendance/students/${studentA}/history`)
      .set(auth(studentToken))
      .expect(403);
    await http().get(`/api/v1/students/${studentB}/timeline`).set(auth(parentToken)).expect(403);
    await http().get(`/api/v1/students/${studentA}/timeline`).set(auth(parentToken)).expect(200);
  });

  it("M-2: presence, transport, timeline and cards stay within the teacher's classes", async () => {
    await http()
      .post('/api/v1/presence/events')
      .set(auth(adminToken))
      .send({ studentId: studentB, eventType: 'RECEPTION_CHECKIN', method: 'MANUAL' })
      .expect(201);
    await http().get(`/api/v1/students/${studentB}/timeline`).set(auth(teacherAToken)).expect(403);
    const presence = await http()
      .get('/api/v1/presence/events')
      .set(auth(teacherAToken))
      .expect(200);
    expect(hasClassB(presence.body)).toBe(false);
    await http()
      .get(`/api/v1/presence/events?studentId=${studentB}`)
      .set(auth(teacherAToken))
      .expect(403);
    await http()
      .get(`/api/v1/transport/events?studentId=${studentB}`)
      .set(auth(teacherAToken))
      .expect(403);
    const transport = await http()
      .get('/api/v1/transport/events')
      .set(auth(teacherAToken))
      .expect(200);
    expect(hasClassB(transport.body)).toBe(false);
    await http().get(`/api/v1/cards?studentId=${studentB}`).set(auth(teacherAToken)).expect(403);
    // A typed-in student must be one of the teacher's; their own class still works.
    await http()
      .post('/api/v1/presence/events')
      .set(auth(teacherAToken))
      .send({ studentId: studentB, eventType: 'RECEPTION_CHECKIN', method: 'MANUAL' })
      .expect(403);
    await http()
      .post('/api/v1/presence/events')
      .set(auth(teacherAToken))
      .send({ studentId: studentA, eventType: 'RECEPTION_CHECKIN', method: 'MANUAL' })
      .expect(201);
  });

  it('M-3: shared homework follows the teacher app rules', async () => {
    const hw = await http()
      .post('/api/v1/homework')
      .set(auth(adminToken))
      .send({ sectionId: sectionA, subject: 'Art', title: 'Admin homework', dueDate: '2026-12-10' })
      .expect(201);
    await http()
      .patch(`/api/v1/homework/${hw.body.id}`)
      .set(auth(teacherAToken))
      .send({ title: 'changed by teacher A' })
      .expect(403);
    await http().delete(`/api/v1/homework/${hw.body.id}`).set(auth(teacherAToken)).expect(403);
    await http()
      .post('/api/v1/homework')
      .set(auth(teacherAToken))
      .send({ sectionId: sectionA, subject: 'Art', title: 'x', dueDate: '2026-12-10' })
      .expect(403);
    const own = await http()
      .post('/api/v1/homework')
      .set(auth(teacherAToken))
      .send({ sectionId: sectionA, subject: 'Mathematics', title: 'Ch 4', dueDate: '2026-12-10' })
      .expect(201);
    await http()
      .patch(`/api/v1/homework/${own.body.id}`)
      .set(auth(teacherAToken))
      .send({ subject: 'Art' })
      .expect(403);
    await http()
      .patch(`/api/v1/homework/${own.body.id}`)
      .set(auth(teacherAToken))
      .send({ title: 'Ch 4 and 5' })
      .expect(200);
    await http().delete(`/api/v1/homework/${own.body.id}`).set(auth(teacherAToken)).expect(204);
  });

  it("M-4: shared grade list and report show only the teacher's subjects", async () => {
    await http()
      .post('/api/v1/grade-records')
      .set(auth(adminToken))
      .send({ studentId: studentA, subject: 'Art', assessment: 'Final', score: 9, maxScore: 10 })
      .expect(201);
    await http()
      .post('/api/v1/grade-records')
      .set(auth(adminToken))
      .send({
        studentId: studentA,
        subject: 'Mathematics',
        assessment: 'Final',
        score: 8,
        maxScore: 10,
      })
      .expect(201);
    const list = await http()
      .get(`/api/v1/grade-records?studentId=${studentA}`)
      .set(auth(teacherAToken))
      .expect(200);
    const subjects = (list.body as Array<{ subject: string }>).map((g) => g.subject);
    expect(subjects).toContain('Mathematics');
    expect(subjects).not.toContain('Art');
    const report = await http()
      .get(`/api/v1/grade-records/students/${studentA}/report`)
      .set(auth(teacherAToken))
      .expect(200);
    expect(JSON.stringify(report.body)).not.toContain('Art');
    // The parent still sees every subject of their own child.
    const parent = await http()
      .get(`/api/v1/grade-records?studentId=${studentA}`)
      .set(auth(parentToken))
      .expect(200);
    expect((parent.body as Array<{ subject: string }>).map((g) => g.subject)).toContain('Art');
  });

  it('M-5: a teacher records only their own attendance and sees only their own row', async () => {
    await http()
      .post('/api/v1/attendance/teachers')
      .set(auth(teacherAToken))
      .send({ teacherId: teacherBId, date: '2026-11-29', status: 'ABSENT' })
      .expect(403);
    await http()
      .post('/api/v1/attendance/teachers')
      .set(auth(teacherAToken))
      .send({ teacherId: teacherAId, date: '2026-11-29', status: 'PRESENT' })
      .expect(200);
    await http()
      .post('/api/v1/attendance/teachers')
      .set(auth(adminToken))
      .send({ teacherId: teacherBId, date: '2026-11-29', status: 'PRESENT' })
      .expect(200);
    const mine = await http()
      .get('/api/v1/attendance/teachers?date=2026-11-29')
      .set(auth(teacherAToken))
      .expect(200);
    expect((mine.body as Array<{ teacherId: string }>).map((r) => r.teacherId)).toEqual([
      teacherAId,
    ]);
    const all = await http()
      .get('/api/v1/attendance/teachers?date=2026-11-29')
      .set(auth(adminToken))
      .expect(200);
    expect(all.body).toHaveLength(2);
  });

  it('L-1: a timetable whose semester has ended no longer grants a class', async () => {
    // Class C comes only from the published plan; end its semester and it drops out.
    const before = await http().get('/api/v1/teacher/classes').set(auth(teacherAToken)).expect(200);
    expect(JSON.stringify(before.body)).toContain(sectionC);
    await withPlatform(prisma, (tx) =>
      tx.semester.update({ where: { id: semesterId }, data: { endDate: new Date('2021-06-30') } }),
    );
    try {
      await http()
        .get(`/api/v1/attendance/students/current-class?sectionId=${sectionC}`)
        .set(auth(teacherAToken))
        .expect(403);
      const after = await http()
        .get('/api/v1/teacher/classes')
        .set(auth(teacherAToken))
        .expect(200);
      expect(JSON.stringify(after.body)).not.toContain(sectionC);
    } finally {
      await withPlatform(prisma, (tx) =>
        tx.semester.update({
          where: { id: semesterId },
          data: { endDate: new Date('2035-06-30') },
        }),
      );
    }
  });

  it('L-4: staff who are also parents keep their staff view', async () => {
    const token = await login('secretary@teacher-review.example');
    const list = await http().get('/api/v1/students').set(auth(token)).expect(200);
    expect(hasClassB(list.body)).toBe(true);
  });

  it('L-5: a teacher who is also a parent reads, but does not write, for their own child', async () => {
    await http().get(`/api/v1/behavior?studentId=${studentA}`).set(auth(teacherBToken)).expect(200);
    await http()
      .post('/api/v1/behavior')
      .set(auth(teacherBToken))
      .send({ studentId: studentA, type: 'POSITIVE', title: 'My child', date: '2026-11-29' })
      .expect(403);
  });
});
