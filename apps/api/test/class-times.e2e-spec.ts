/**
 * Class times per grade (owner, 26 Dec 2026), end to end against a real PostgreSQL: the school
 * sets class times for some grades, the Timetable fills new classes from them, times typed by hand
 * change only when the school confirms, and the Student app gets the real breaks and lunch.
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

const TENANT = '5c1ed01e-0000-4000-8000-00000000c7e1';
const OTHER = '5c1ed01e-0000-4000-8000-00000000c7e2';
const SLUG = 'class-times-e2e';
const OTHER_SLUG = 'class-times-e2e-other';
const PASSWORD = 'Sup3rSecret!';
// Sunday 10:50 in Amman (UTC+3): inside lunch for grade 1 (10:35-11:05).
const AT_LUNCH = '2026-06-07T07:50:00.000Z';

describe('Class times per grade (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  let studentToken: string;
  let teacherToken: string;
  let otherAdminToken: string;
  let campusId: string;
  let semesterId: string;
  let grade1Id: string;
  let grade4Id: string;
  let section1Id: string;
  let mathId: string;
  let teacherId: string;
  let planId: string;
  let classTimesId: string;

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const login = async (email: string, tenantSlug = SLUG) =>
    (
      await http()
        .post('/api/v1/auth/login')
        .send({ email, password: PASSWORD, tenantSlug })
        .expect(200)
    ).body.accessToken as string;

  const lowerGrades = (gradeIds: string[]) => ({
    name: 'Grades 1 to 3',
    firstClassStart: '08:00',
    classCount: 6,
    classMinutes: 45,
    minutesBetweenClasses: 5,
    breaks: [
      { kind: 'BREAK', afterClass: 2, minutes: 15 },
      { kind: 'LUNCH', afterClass: 3, minutes: 30 },
    ],
    gradeIds,
  });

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
      await tx.tenant.deleteMany({ where: { id: { in: [TENANT, OTHER] } } });
      await tx.tenant.create({ data: { id: TENANT, name: SLUG, slug: SLUG, status: 'ACTIVE' } });
      await tx.tenant.create({
        data: { id: OTHER, name: OTHER_SLUG, slug: OTHER_SLUG, status: 'ACTIVE' },
      });
      await rbac.provisionTenantRoles(tx, TENANT);
      await rbac.provisionTenantRoles(tx, OTHER);
      const mk = async (tenantId: string, email: string, role: RoleKey) => {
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
        return u.id;
      };
      return {
        admin: await mk(TENANT, 'admin@ct.example', RoleKey.SchoolAdmin),
        student: await mk(TENANT, 'student@ct.example', RoleKey.Student),
        teacher: await mk(TENANT, 'teacher@ct.example', RoleKey.Teacher),
        other: await mk(OTHER, 'admin@ct-other.example', RoleKey.SchoolAdmin),
      };
    });

    adminToken = await login('admin@ct.example');
    studentToken = await login('student@ct.example');
    teacherToken = await login('teacher@ct.example');
    otherAdminToken = await login('admin@ct-other.example', OTHER_SLUG);

    const school = await http()
      .post('/api/v1/schools')
      .set(auth(adminToken))
      .send({ nameEn: 'Amman School', nameAr: 'مدرسة عمان', timezone: 'Asia/Amman' })
      .expect(201);
    campusId = (
      await http()
        .post('/api/v1/campuses')
        .set(auth(adminToken))
        .send({ schoolId: school.body.id, nameEn: 'Main', nameAr: 'الرئيسي', isMain: true })
        .expect(201)
    ).body.id;
    const year = await http()
      .post('/api/v1/academic-years')
      .set(auth(adminToken))
      .send({
        campusId,
        name: '2025/2026',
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
    const grade = (nameEn: string, level: number) =>
      http()
        .post('/api/v1/grades')
        .set(auth(adminToken))
        .send({ campusId, nameEn, nameAr: nameEn, level })
        .expect(201);
    grade1Id = (await grade('Grade 1', 1)).body.id;
    grade4Id = (await grade('Grade 4', 4)).body.id;
    section1Id = (
      await http()
        .post('/api/v1/sections')
        .set(auth(adminToken))
        .send({ gradeId: grade1Id, name: 'A' })
        .expect(201)
    ).body.id;

    teacherId = await withPlatform(prisma, async (tx) => {
      await tx.student.create({
        data: {
          tenantId: TENANT,
          userId: users.student,
          sectionId: section1Id,
          firstNameEn: 'Lina',
          lastNameEn: 'Haddad',
          firstNameAr: 'لينا',
          lastNameAr: 'حداد',
          qrCode: `qr-${TENANT}`,
        },
      });
      const teacher = await tx.teacher.create({
        data: {
          tenantId: TENANT,
          userId: users.teacher,
          firstNameEn: 'Omar',
          lastNameEn: 'Saleh',
          firstNameAr: 'عمر',
          lastNameAr: 'صالح',
        },
      });
      return teacher.id;
    });

    mathId = (
      await http()
        .post('/api/v1/subjects')
        .set(auth(adminToken))
        .send({ nameEn: 'Mathematics', nameAr: 'رياضيات', code: 'MATH' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await withPlatform(prisma, (tx) =>
      tx.tenant.deleteMany({ where: { id: { in: [TENANT, OTHER] } } }),
    );
    await app.close();
  });

  it('saves class times for some grades and shows the day they make', async () => {
    const res = await http()
      .post('/api/v1/schedule/class-times')
      .set(auth(adminToken))
      .send({ campusId, ...lowerGrades([grade1Id]) })
      .expect(201);
    classTimesId = res.body.id;
    expect(res.body.gradeIds).toEqual([grade1Id]);
    expect(res.body.day.classes[3]).toEqual({
      classNumber: 4,
      startTime: '11:05',
      endTime: '11:50',
    });
    expect(res.body.day.breaks).toEqual([
      { kind: 'BREAK', afterClass: 2, startTime: '09:35', endTime: '09:50' },
      { kind: 'LUNCH', afterClass: 3, startTime: '10:35', endTime: '11:05' },
    ]);

    const list = await http()
      .get(`/api/v1/schedule/class-times?campusId=${campusId}`)
      .set(auth(adminToken))
      .expect(200);
    expect(list.body.classTimes).toHaveLength(1);
    expect(list.body.grades.find((g: { id: string }) => g.id === grade1Id).classTimesId).toBe(
      classTimesId,
    );
    expect(list.body.grades.find((g: { id: string }) => g.id === grade4Id).classTimesId).toBeNull();
  });

  it('refuses a day that cannot work and lunch after the last class', async () => {
    await http()
      .post('/api/v1/schedule/class-times')
      .set(auth(adminToken))
      .send({
        campusId,
        ...lowerGrades([]),
        breaks: [{ kind: 'LUNCH', afterClass: 6, minutes: 30 }],
      })
      .expect(400);
    await http()
      .post('/api/v1/schedule/class-times')
      .set(auth(adminToken))
      .send({ campusId, ...lowerGrades([]), firstClassStart: '22:00' })
      .expect(400);
  });

  it('lets only timetable managers change class times, and only in their own school', async () => {
    await http()
      .post('/api/v1/schedule/class-times')
      .set(auth(teacherToken))
      .send({ campusId, ...lowerGrades([]) })
      .expect(403);
    await http()
      .get(`/api/v1/schedule/class-times?campusId=${campusId}`)
      .set(auth(studentToken))
      .expect(403);
    await http()
      .put(`/api/v1/schedule/class-times/${classTimesId}`)
      .set(auth(otherAdminToken))
      .send(lowerGrades([]))
      .expect(404);
    await http()
      .get(`/api/v1/schedule/class-times?campusId=${campusId}`)
      .set(auth(otherAdminToken))
      .expect(400);
  });

  it('fills a new class from the class times and keeps hand-typed times until confirmed', async () => {
    planId = (
      await http()
        .post('/api/v1/schedule/plans')
        .set(auth(adminToken))
        .send({ semesterId, name: 'Plan' })
        .expect(201)
    ).body.id;
    const add = (body: Record<string, unknown>) =>
      http()
        .post(`/api/v1/schedule/plans/${planId}/classes`)
        .set(auth(adminToken))
        .send({ sectionId: section1Id, dayOfWeek: 'SUN', subjectId: mathId, teacherId, ...body });

    // No times sent: they come from the class times.
    const c3 = await add({ classNumber: 3 }).expect(201);
    expect([c3.body.startTime, c3.body.endTime]).toEqual(['09:50', '10:35']);
    const c4 = await add({ classNumber: 4 }).expect(201);
    expect([c4.body.startTime, c4.body.endTime]).toEqual(['11:05', '11:50']);
    // Class 7 is past the grade's six classes: the times must be sent.
    await add({ classNumber: 7 }).expect(400);
    // Times typed by hand are kept as typed.
    await add({ classNumber: 2, startTime: '08:45', endTime: '09:30' }).expect(201);

    const preview = await http()
      .post(`/api/v1/schedule/plans/${planId}/apply-class-times`)
      .set(auth(adminToken))
      .send({ sectionId: section1Id })
      .expect(200);
    expect(preview.body).toEqual({ classes: 3, toChange: 1, outsideClassTimes: 0, changed: 0 });
    let rows = await http()
      .get(`/api/v1/schedule/plans/${planId}/sections/${section1Id}/classes`)
      .set(auth(adminToken))
      .expect(200);
    expect(rows.body.find((c: { classNumber: number }) => c.classNumber === 2).startTime).toBe(
      '08:45',
    );

    const applied = await http()
      .post(`/api/v1/schedule/plans/${planId}/apply-class-times`)
      .set(auth(adminToken))
      .send({ sectionId: section1Id, confirm: true })
      .expect(200);
    expect(applied.body.changed).toBe(1);
    rows = await http()
      .get(`/api/v1/schedule/plans/${planId}/sections/${section1Id}/classes`)
      .set(auth(adminToken))
      .expect(200);
    expect(rows.body.find((c: { classNumber: number }) => c.classNumber === 2).startTime).toBe(
      '08:50',
    );
  });

  it('gives the Student app the real breaks and lunch', async () => {
    await http().post(`/api/v1/schedule/plans/${planId}/publish`).set(auth(adminToken)).expect(200);

    const tt = await http().get('/api/v1/me/timetable').set(auth(studentToken)).expect(200);
    const sunday = tt.body.find((d: { dayOfWeek: string }) => d.dayOfWeek === 'SUN');
    expect(sunday.classes.map((c: { classNumber: number }) => c.classNumber)).toEqual([2, 3, 4]);
    expect(sunday.breaks).toEqual([
      { kind: 'BREAK', afterClassNumber: 2, startTime: '09:35', endTime: '09:50' },
      { kind: 'LUNCH', afterClassNumber: 3, startTime: '10:35', endTime: '11:05' },
    ]);

    const live = await http()
      .get(`/api/v1/schedule/current?sectionId=${section1Id}&at=${AT_LUNCH}`)
      .set(auth(adminToken))
      .expect(200);
    expect(live.body.state).toBe('LUNCH_BREAK');
  });

  it('leaves timetables as they are when class times are deleted', async () => {
    await http()
      .delete(`/api/v1/schedule/class-times/${classTimesId}`)
      .set(auth(adminToken))
      .expect(204);
    const tt = await http().get('/api/v1/me/timetable').set(auth(studentToken)).expect(200);
    const sunday = tt.body.find((d: { dayOfWeek: string }) => d.dayOfWeek === 'SUN');
    expect(sunday.classes).toHaveLength(3);
    expect(sunday.breaks).toEqual([]);
  });
});
