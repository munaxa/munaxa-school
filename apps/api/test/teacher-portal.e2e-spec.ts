/**
 * Teacher app (H-6) and teacher scoping on the shared endpoints (M-8), against a real PostgreSQL
 * with RLS. Two teachers in one school: each sees and changes only the classes they teach, never
 * the other teacher's class, other subjects, or school-wide lists. Staff with school-wide
 * permissions keep their full view.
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

const TENANT = '7eac4e70-0000-4000-8000-00000000e2e7';
const SLUG = 'teacher-app-e2e';
const PASSWORD = 'Sup3rSecret!';

describe('Teacher app (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  let teacherAToken: string;
  let teacherBToken: string;
  let unlinkedToken: string;
  let parentToken: string;

  let semesterId: string;
  let gradeId: string;
  let sectionA: string;
  let sectionB: string;
  let sectionC: string;
  let studentA: string;
  let studentB: string;
  let teacherAId: string;
  let homeworkId: string;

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
        admin: await mk('admin@teacher-app.example', RoleKey.SchoolAdmin),
        teacherA: await mk('a@teacher-app.example', RoleKey.Teacher),
        teacherB: await mk('b@teacher-app.example', RoleKey.Teacher),
        unlinked: await mk('unlinked@teacher-app.example', RoleKey.Teacher),
        parent: await mk('parent@teacher-app.example', RoleKey.Parent),
        studentUser: await mk('student@teacher-app.example', RoleKey.Student),
      };
    });

    adminToken = await login('admin@teacher-app.example');
    teacherAToken = await login('a@teacher-app.example');
    teacherBToken = await login('b@teacher-app.example');
    unlinkedToken = await login('unlinked@teacher-app.example');
    parentToken = await login('parent@teacher-app.example');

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
    gradeId = grade.body.id;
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

  describe('my classes', () => {
    it('lists only the classes the teacher teaches, with their subjects', async () => {
      const res = await http().get('/api/v1/teacher/classes').set(auth(teacherAToken)).expect(200);
      const byId = new Map(res.body.map((c: { sectionId: string }) => [c.sectionId, c]));
      expect([...byId.keys()].sort()).toEqual([sectionA, sectionC].sort());
      expect(byId.get(sectionA)).toMatchObject({ subjects: ['Mathematics'], studentCount: 1 });
      expect((byId.get(sectionC) as { subjects: string[] }).subjects).toEqual(
        expect.arrayContaining(['Science', 'علوم']),
      );

      const b = await http().get('/api/v1/teacher/classes').set(auth(teacherBToken)).expect(200);
      expect(b.body).toHaveLength(1);
      expect(b.body[0]).toMatchObject({ sectionId: sectionB, anySubject: true });
    });

    it('returns the profile and refuses accounts without a teacher profile', async () => {
      const me = await http().get('/api/v1/teacher/me').set(auth(teacherAToken)).expect(200);
      expect(me.body).toMatchObject({ firstNameEn: 'Ahmed', classCount: 2 });
      await http().get('/api/v1/teacher/classes').set(auth(unlinkedToken)).expect(403);
      await http().get('/api/v1/teacher/classes').set(auth(adminToken)).expect(403);
      await http().get('/api/v1/teacher/classes').set(auth(parentToken)).expect(403);
    });

    it('shows the roster of an own class only', async () => {
      const roster = await http()
        .get(`/api/v1/teacher/classes/${sectionA}/students`)
        .set(auth(teacherAToken))
        .expect(200);
      expect(roster.body.map((s: { id: string }) => s.id)).toEqual([studentA]);
      expect(roster.body[0].qrCode).toBeUndefined();
      await http()
        .get(`/api/v1/teacher/classes/${sectionB}/students`)
        .set(auth(teacherAToken))
        .expect(403);
    });
  });

  describe('timetable', () => {
    it('returns a seven-day week from the published plan', async () => {
      // 2026-12-06 is a Sunday.
      const res = await http()
        .get('/api/v1/teacher/timetable/week?from=2026-12-06')
        .set(auth(teacherAToken))
        .expect(200);
      expect(res.body).toHaveLength(7);
      expect(res.body[0].date).toBe('2026-12-06');
      expect(res.body[0].classes[0]).toMatchObject({ sectionId: sectionC, startTime: '08:00' });
      const day = await http()
        .get('/api/v1/teacher/timetable?date=2026-12-07')
        .set(auth(teacherAToken))
        .expect(200);
      expect(day.body.classes).toHaveLength(1);
      expect(day.body.classes[0].attendanceTaken).toBe(false);
      await http()
        .get('/api/v1/teacher/timetable?date=07/12/2026')
        .set(auth(teacherAToken))
        .expect(400);
    });
  });

  describe('homework', () => {
    it('sets homework only for own classes and own subjects', async () => {
      const hw = await http()
        .post('/api/v1/teacher/homework')
        .set(auth(teacherAToken))
        .send({
          sectionId: sectionA,
          subject: 'mathematics',
          title: 'Fractions',
          dueDate: '2026-12-10',
        })
        .expect(201);
      homeworkId = hw.body.id;
      await http()
        .post('/api/v1/teacher/homework')
        .set(auth(teacherAToken))
        .send({ sectionId: sectionA, subject: 'Science', title: 'X', dueDate: '2026-12-10' })
        .expect(403);
      await http()
        .post('/api/v1/teacher/homework')
        .set(auth(teacherAToken))
        .send({ sectionId: sectionB, subject: 'Mathematics', title: 'X', dueDate: '2026-12-10' })
        .expect(403);

      const list = await http()
        .get('/api/v1/teacher/homework')
        .set(auth(teacherAToken))
        .expect(200);
      expect(list.body).toHaveLength(1);
      expect(list.body[0]).toMatchObject({ id: homeworkId, mine: true });
      const other = await http()
        .get('/api/v1/teacher/homework')
        .set(auth(teacherBToken))
        .expect(200);
      expect(other.body).toHaveLength(0);
    });

    it('lets only the teacher who set it change or remove it', async () => {
      await http()
        .patch(`/api/v1/teacher/homework/${homeworkId}`)
        .set(auth(teacherBToken))
        .send({ title: 'Hijacked' })
        .expect(404);
      await http()
        .delete(`/api/v1/teacher/homework/${homeworkId}`)
        .set(auth(teacherBToken))
        .expect(404);
      const ok = await http()
        .patch(`/api/v1/teacher/homework/${homeworkId}`)
        .set(auth(teacherAToken))
        .send({ title: 'Fractions, part 1' })
        .expect(200);
      expect(ok.body.title).toBe('Fractions, part 1');
    });

    it('blocks the shared homework endpoints for other classes', async () => {
      await http()
        .get(`/api/v1/homework?sectionId=${sectionA}`)
        .set(auth(teacherBToken))
        .expect(403);
      await http().get(`/api/v1/homework/${homeworkId}`).set(auth(teacherBToken)).expect(403);
      await http()
        .post('/api/v1/homework')
        .set(auth(teacherBToken))
        .send({ sectionId: sectionA, subject: 'Art', title: 'X', dueDate: '2026-12-10' })
        .expect(403);
      // School-wide staff keep the full view.
      await http().get(`/api/v1/homework?sectionId=${sectionA}`).set(auth(adminToken)).expect(200);
    });
  });

  describe('homework hand-ins', () => {
    const missingNotices = () =>
      withPlatform(prisma, (tx) =>
        tx.notification.findMany({ where: { tenantId: TENANT, type: 'HomeworkMissing' } }),
      );

    it('tells the parents once when a student is marked missing', async () => {
      const hw = await http()
        .post('/api/v1/teacher/homework')
        .set(auth(teacherAToken))
        .send({
          sectionId: sectionA,
          subject: 'Mathematics',
          title: 'Times tables',
          // Due a few days ago, so it is past due and still inside the class page's 30-day window
          // ("shows an overview of own classes only" counts it). A fixed date ran out of the window.
          dueDate: new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10),
        })
        .expect(201);

      const view = await http()
        .get(`/api/v1/teacher/homework/${hw.body.id}/hand-ins`)
        .set(auth(teacherAToken))
        .expect(200);
      expect(view.body.canMarkMissing).toBe(true);
      expect(view.body.students).toEqual([
        expect.objectContaining({ id: studentA, handIn: null, parentNotified: false }),
      ]);

      const first = await http()
        .put(`/api/v1/teacher/homework/${hw.body.id}/hand-ins`)
        .set(auth(teacherAToken))
        .send({ entries: [{ studentId: studentA, status: 'MISSING' }] })
        .expect(200);
      expect(first.body).toEqual({ saved: 1, parentsNotified: 1 });

      const notices = await missingNotices();
      expect(notices).toHaveLength(1);
      const notice = notices[0]!;
      expect(notice.titleEn).toBe('Homework not handed in');
      expect(notice.bodyEn).toContain('Lina S');
      expect(notice.bodyEn).toContain('Times tables');
      expect(notice.bodyAr).toContain('Lina س');
      expect(notice.data).toMatchObject({ studentId: studentA, homeworkId: hw.body.id });

      // Saving again, or flipping to handed in and back, never messages the parents twice.
      for (const status of ['MISSING', 'HANDED_IN', 'MISSING']) {
        const again = await http()
          .put(`/api/v1/teacher/homework/${hw.body.id}/hand-ins`)
          .set(auth(teacherAToken))
          .send({ entries: [{ studentId: studentA, status }] })
          .expect(200);
        expect(again.body.parentsNotified).toBe(0);
      }
      expect(await missingNotices()).toHaveLength(1);

      const after = await http()
        .get(`/api/v1/teacher/homework/${hw.body.id}/hand-ins`)
        .set(auth(teacherAToken))
        .expect(200);
      expect(after.body.students[0]).toMatchObject({ handIn: 'MISSING', parentNotified: true });

      // The homework list says how many students are marked.
      const list = await http()
        .get(`/api/v1/teacher/homework?sectionId=${sectionA}`)
        .set(auth(teacherAToken))
        .expect(200);
      expect(list.body.find((h: { id: string }) => h.id === hw.body.id)).toMatchObject({
        markedCount: 1,
      });
    });

    it('marks only students of the class, only for the teacher of the subject', async () => {
      const hw = await http()
        .post('/api/v1/teacher/homework')
        .set(auth(teacherAToken))
        .send({
          sectionId: sectionA,
          subject: 'Mathematics',
          title: 'Shapes',
          dueDate: '2026-11-29',
        })
        .expect(201);
      const url = `/api/v1/teacher/homework/${hw.body.id}/hand-ins`;
      // A student of another class.
      await http()
        .put(url)
        .set(auth(teacherAToken))
        .send({ entries: [{ studentId: studentB, status: 'MISSING' }] })
        .expect(400);
      await http()
        .put(url)
        .set(auth(teacherAToken))
        .send({ entries: [{ studentId: studentA, status: 'GONE' }] })
        .expect(400);
      // Another teacher, a parent and school-wide staff without a teacher profile.
      await http().get(url).set(auth(teacherBToken)).expect(404);
      await http()
        .put(url)
        .set(auth(teacherBToken))
        .send({ entries: [{ studentId: studentA, status: 'MISSING' }] })
        .expect(404);
      await http().get(url).set(auth(parentToken)).expect(403);
      await http().get(url).set(auth(adminToken)).expect(403);
    });

    it('cannot mark a student missing before the homework is due', async () => {
      const hw = await http()
        .post('/api/v1/teacher/homework')
        .set(auth(teacherAToken))
        .send({
          sectionId: sectionA,
          subject: 'Mathematics',
          title: 'Later',
          dueDate: '2035-06-01',
        })
        .expect(201);
      const url = `/api/v1/teacher/homework/${hw.body.id}/hand-ins`;
      const view = await http().get(url).set(auth(teacherAToken)).expect(200);
      expect(view.body.canMarkMissing).toBe(false);
      await http()
        .put(url)
        .set(auth(teacherAToken))
        .send({ entries: [{ studentId: studentA, status: 'MISSING' }] })
        .expect(400);
      await http()
        .put(url)
        .set(auth(teacherAToken))
        .send({ entries: [{ studentId: studentA, status: 'HANDED_IN' }] })
        .expect(200);
    });
  });

  describe('class pages', () => {
    it('shows an overview of own classes only', async () => {
      const res = await http()
        .get(`/api/v1/teacher/classes/${sectionA}/overview`)
        .set(auth(teacherAToken))
        .expect(200);
      expect(res.body).toMatchObject({ sectionId: sectionA, studentCount: 1 });
      expect(res.body.missingHandIns).toBeGreaterThanOrEqual(1);
      await http()
        .get(`/api/v1/teacher/classes/${sectionB}/overview`)
        .set(auth(teacherAToken))
        .expect(403);
      await http()
        .get(`/api/v1/teacher/classes/${sectionA}/overview`)
        .set(auth(parentToken))
        .expect(403);
    });

    it('keeps lesson plans to own classes, own subjects and own plans', async () => {
      const plan = await http()
        .post('/api/v1/teacher/lesson-plans')
        .set(auth(teacherAToken))
        .send({
          sectionId: sectionA,
          subject: 'Mathematics',
          date: '2026-12-07',
          classNumber: 2,
          title: 'Adding fractions',
          objectives: 'Add fractions with the same denominator',
        })
        .expect(201);
      await http()
        .post('/api/v1/teacher/lesson-plans')
        .set(auth(teacherAToken))
        .send({ sectionId: sectionA, subject: 'Art', date: '2026-12-07', title: 'X' })
        .expect(403);
      await http()
        .post('/api/v1/teacher/lesson-plans')
        .set(auth(teacherAToken))
        .send({ sectionId: sectionB, subject: 'Mathematics', date: '2026-12-07', title: 'X' })
        .expect(403);

      const week = await http()
        .get('/api/v1/teacher/lesson-plans?from=2026-12-06')
        .set(auth(teacherAToken))
        .expect(200);
      expect(week.body.map((p: { id: string }) => p.id)).toEqual([plan.body.id]);
      const later = await http()
        .get('/api/v1/teacher/lesson-plans?from=2026-12-14')
        .set(auth(teacherAToken))
        .expect(200);
      expect(later.body).toEqual([]);
      await http()
        .get('/api/v1/teacher/lesson-plans?from=7/12/2026')
        .set(auth(teacherAToken))
        .expect(400);

      // Another teacher neither sees nor changes it.
      const other = await http()
        .get('/api/v1/teacher/lesson-plans?from=2026-12-06')
        .set(auth(teacherBToken))
        .expect(200);
      expect(other.body).toEqual([]);
      await http()
        .patch(`/api/v1/teacher/lesson-plans/${plan.body.id}`)
        .set(auth(teacherBToken))
        .send({ title: 'Mine now' })
        .expect(404);
      await http()
        .delete(`/api/v1/teacher/lesson-plans/${plan.body.id}`)
        .set(auth(teacherBToken))
        .expect(404);

      const moved = await http()
        .patch(`/api/v1/teacher/lesson-plans/${plan.body.id}`)
        .set(auth(teacherAToken))
        .send({ date: '2026-12-08', title: 'Adding fractions, part 2' })
        .expect(200);
      expect(moved.body).toMatchObject({ title: 'Adding fractions, part 2' });
      await http()
        .delete(`/api/v1/teacher/lesson-plans/${plan.body.id}`)
        .set(auth(teacherAToken))
        .expect(204);
      const gone = await http()
        .get('/api/v1/teacher/lesson-plans?from=2026-12-06')
        .set(auth(teacherAToken))
        .expect(200);
      expect(gone.body).toEqual([]);
    });
  });

  describe('grades', () => {
    it('enters an assessment for own students in own subject (all or nothing)', async () => {
      const saved = await http()
        .put(`/api/v1/teacher/classes/${sectionA}/grades`)
        .set(auth(teacherAToken))
        .send({
          subject: 'Mathematics',
          assessment: 'Quiz 1',
          maxScore: 20,
          semesterId,
          entries: [{ studentId: studentA, score: 18 }],
        })
        .expect(200);
      expect(saved.body).toEqual({ saved: 1 });

      // A student from another class in the batch refuses the whole batch.
      await http()
        .put(`/api/v1/teacher/classes/${sectionA}/grades`)
        .set(auth(teacherAToken))
        .send({
          subject: 'Mathematics',
          assessment: 'Quiz 2',
          maxScore: 20,
          entries: [
            { studentId: studentA, score: 10 },
            { studentId: studentB, score: 10 },
          ],
        })
        .expect(403);
      await http()
        .put(`/api/v1/teacher/classes/${sectionA}/grades`)
        .set(auth(teacherAToken))
        .send({
          subject: 'Science',
          assessment: 'Quiz 1',
          maxScore: 20,
          entries: [{ studentId: studentA, score: 10 }],
        })
        .expect(403);
      await http()
        .put(`/api/v1/teacher/classes/${sectionA}/grades`)
        .set(auth(teacherAToken))
        .send({
          subject: 'Mathematics',
          assessment: 'Quiz 3',
          maxScore: 20,
          entries: [{ studentId: studentA, score: 21 }],
        })
        .expect(400);

      const grades = await http()
        .get(`/api/v1/teacher/classes/${sectionA}/grades`)
        .set(auth(teacherAToken))
        .expect(200);
      expect(grades.body.records).toHaveLength(1);
      expect(grades.body.records[0]).toMatchObject({ assessment: 'Quiz 1', studentId: studentA });
      const quiz2 = await withPlatform(prisma, (tx) =>
        tx.gradeRecord.count({ where: { tenantId: TENANT, assessment: 'Quiz 2' } }),
      );
      expect(quiz2).toBe(0);
    });

    it('blocks the shared grade endpoints for other classes and subjects', async () => {
      await http()
        .post('/api/v1/grade-records')
        .set(auth(teacherAToken))
        .send({
          studentId: studentB,
          subject: 'Mathematics',
          assessment: 'X',
          score: 1,
          maxScore: 2,
        })
        .expect(403);
      await http()
        .post('/api/v1/grade-records')
        .set(auth(teacherBToken))
        .send({
          studentId: studentA,
          subject: 'Mathematics',
          assessment: 'X',
          score: 1,
          maxScore: 2,
        })
        .expect(403);
      await http()
        .post('/api/v1/grade-records')
        .set(auth(teacherAToken))
        .send({ studentId: studentA, subject: 'History', assessment: 'X', score: 1, maxScore: 2 })
        .expect(403);
      await http()
        .post('/api/v1/grade-records/import')
        .set(auth(teacherAToken))
        .send({
          csv: `studentId,subject,assessment,score,maxScore\n${studentB},Mathematics,Y,1,2\n`,
        })
        .expect(403);
      await http()
        .get(`/api/v1/grade-records/students/${studentA}/report`)
        .set(auth(teacherBToken))
        .expect(403);
      await http()
        .get(`/api/v1/grade-records?studentId=${studentA}`)
        .set(auth(teacherBToken))
        .expect(403);
      await http()
        .get(`/api/v1/grade-records/students/${studentA}/report`)
        .set(auth(teacherAToken))
        .expect(200);
    });
  });

  describe('exams per grade', () => {
    it("picks one of the grade's exams once the school sets them up", async () => {
      await http()
        .put('/api/v1/exam-setup')
        .set(auth(teacherAToken))
        .send({ grades: [] })
        .expect(403);
      await http()
        .put('/api/v1/exam-setup')
        .set(auth(adminToken))
        .send({
          grades: [
            {
              gradeId,
              exams: [
                { kind: 'FIRST_MONTH', enabled: true, maxMark: 15 },
                { kind: 'SECOND_MONTH', enabled: false, maxMark: 15 },
                { kind: 'PARTICIPATION', enabled: true, maxMark: 10 },
                { kind: 'FINAL', enabled: true, maxMark: 60 },
              ],
            },
          ],
        })
        .expect(200);

      const view = await http()
        .get(`/api/v1/teacher/classes/${sectionA}/grades`)
        .set(auth(teacherAToken))
        .expect(200);
      expect(view.body.exams).toEqual([
        { kind: 'FIRST_MONTH', maxMark: 15 },
        { kind: 'PARTICIPATION', maxMark: 10 },
        { kind: 'FINAL', maxMark: 60 },
      ]);
      expect(view.body.currentSemesterId).toBe(semesterId);
      expect(view.body.semesters.map((x: { id: string }) => x.id)).toEqual([semesterId]);

      const send = (body: Record<string, unknown>) =>
        http()
          .put(`/api/v1/teacher/classes/${sectionA}/grades`)
          .set(auth(teacherAToken))
          .send({ subject: 'Mathematics', entries: [{ studentId: studentA, score: 12 }], ...body });
      await send({ assessment: 'Quiz 9', maxScore: 20, semesterId }).expect(400);
      await send({ examKind: 'SECOND_MONTH', semesterId }).expect(400);
      await send({ examKind: 'FIRST_MONTH' }).expect(400);
      await send({
        examKind: 'FIRST_MONTH',
        semesterId,
        entries: [{ studentId: studentA, score: 16 }],
      }).expect(400);
      await send({ examKind: 'FIRST_MONTH', semesterId, maxScore: 100 }).expect(200);

      const saved = await withPlatform(prisma, (tx) =>
        tx.gradeRecord.findFirst({
          where: { tenantId: TENANT, studentId: studentA, examKind: 'FIRST_MONTH' },
        }),
      );
      expect(saved).toMatchObject({ assessment: 'First month exam', semesterId });
      expect(Number(saved?.maxScore)).toBe(15);
    });
  });

  describe('attendance and shared lists', () => {
    it('marks attendance only for own classes and their students', async () => {
      const body = (sectionId: string, studentId: string) => ({
        sectionId,
        date: '2026-12-07',
        classNumber: 1,
        records: [{ studentId, status: 'PRESENT' }],
      });
      await http()
        .post('/api/v1/attendance/students/bulk')
        .set(auth(teacherAToken))
        .send(body(sectionA, studentA))
        .expect(200);
      await http()
        .post('/api/v1/attendance/students/bulk')
        .set(auth(teacherAToken))
        .send(body(sectionB, studentB))
        .expect(403);
      await http()
        .post('/api/v1/attendance/students/bulk')
        .set(auth(teacherAToken))
        .send(body(sectionA, studentB))
        .expect(403);
      await http()
        .post('/api/v1/attendance/students/bulk')
        .set(auth(unlinkedToken))
        .send(body(sectionA, studentA))
        .expect(403);
      await http()
        .get(`/api/v1/attendance/students?sectionId=${sectionB}&date=2026-12-07`)
        .set(auth(teacherAToken))
        .expect(403);
      await http()
        .post('/api/v1/attendance/students/qr')
        .set(auth(teacherAToken))
        .send({ qrCode: `qr-${TENANT}-Omar` })
        .expect(403);
      await http()
        .post('/api/v1/attendance/students/bulk')
        .set(auth(adminToken))
        .send(body(sectionB, studentB))
        .expect(200);

      // The day view ticks the lesson whose attendance is now saved.
      const day = await http()
        .get('/api/v1/teacher/timetable?date=2026-12-07')
        .set(auth(teacherAToken))
        .expect(200);
      for (const c of day.body.classes as Array<{
        sectionId: string;
        classNumber: number;
        attendanceTaken: boolean;
      }>) {
        expect(c.attendanceTaken).toBe(c.sectionId === sectionA && c.classNumber === 1);
      }
    });

    it('lists the behaviour notes a teacher wrote in an own class only', async () => {
      const today = new Date().toISOString().slice(0, 10);
      const note = await http()
        .post('/api/v1/behavior')
        .set(auth(teacherAToken))
        .send({
          studentId: studentA,
          type: 'POSITIVE',
          title: 'Helped a classmate',
          points: 2,
          date: today,
        })
        .expect(201);
      const mine = await http()
        .get(`/api/v1/teacher/classes/${sectionA}/behavior`)
        .set(auth(teacherAToken))
        .expect(200);
      expect(mine.body).toEqual([
        expect.objectContaining({
          id: note.body.id,
          title: 'Helped a classmate',
          student: expect.objectContaining({ id: studentA }),
        }),
      ]);
      await http()
        .get(`/api/v1/teacher/classes/${sectionA}/behavior`)
        .set(auth(teacherBToken))
        .expect(403);
    });

    it('lists only own classes and their students on the shared lists', async () => {
      const sections = await http().get('/api/v1/sections').set(auth(teacherAToken)).expect(200);
      expect(sections.body.map((s: { id: string }) => s.id).sort()).toEqual(
        [sectionA, sectionC].sort(),
      );
      await http().get(`/api/v1/sections/${sectionB}`).set(auth(teacherAToken)).expect(403);
      const unlinked = await http().get('/api/v1/sections').set(auth(unlinkedToken)).expect(200);
      expect(unlinked.body).toEqual([]);
      const students = await http().get('/api/v1/students').set(auth(teacherAToken)).expect(200);
      expect(students.body.map((s: { id: string }) => s.id)).toEqual([studentA]);
      const other = await http()
        .get(`/api/v1/students?sectionId=${sectionB}`)
        .set(auth(teacherAToken))
        .expect(200);
      expect(other.body).toEqual([]);
      const all = await http().get('/api/v1/sections').set(auth(adminToken)).expect(200);
      expect(all.body).toHaveLength(3);
    });
  });

  describe('class messages', () => {
    it('messages an own class (students and parents) and lists what was sent', async () => {
      const sent = await http()
        .post('/api/v1/teacher/messages')
        .set(auth(teacherAToken))
        .send({ sectionId: sectionA, title: 'Trip', body: 'Science trip on Thursday.' })
        .expect(201);
      expect(sent.body.recipients).toBe(2);
      await http()
        .post('/api/v1/teacher/messages')
        .set(auth(teacherAToken))
        .send({ sectionId: sectionB, title: 'X', body: 'Y' })
        .expect(403);

      const mine = await http()
        .get('/api/v1/teacher/messages/sent')
        .set(auth(teacherAToken))
        .expect(200);
      expect(mine.body.map((m: { title: string }) => m.title)).toEqual(['Trip']);
      const others = await http()
        .get('/api/v1/teacher/messages/sent')
        .set(auth(teacherBToken))
        .expect(200);
      expect(others.body).toEqual([]);

      const inbox = await withPlatform(prisma, (tx) =>
        tx.notification.count({ where: { tenantId: TENANT, announcementId: sent.body.id } }),
      );
      expect(inbox).toBe(2);
    });
  });
});
