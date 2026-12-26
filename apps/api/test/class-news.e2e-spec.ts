/**
 * Daily class summaries and exam schedules (owner, 26 Dec 2026: what schools send on WhatsApp).
 * The office writes one summary for chosen classes of a grade and sends it once; students and
 * parents of those classes read it (and get one alert), others do not. Exam schedules reach the
 * grade's students and parents only once published.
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

const TENANT = 'c1a55d47-0000-4000-8000-000000000026';
const SLUG = 'class-news';
const PASSWORD = 'Sup3rSecret!';

function isoInDays(days: number): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

describe('Daily class summaries and exam schedules (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  let teacherToken: string;
  let parentToken: string;
  let studentToken: string;
  let otherParentToken: string;
  let gradeId: string;
  let sectionA: string;
  let sectionB: string;
  let studentA: string;
  let studentB: string;

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());

  async function login(email: string): Promise<string> {
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD, tenantSlug: SLUG })
      .expect(200);
    return res.body.accessToken as string;
  }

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
        admin: await mk('admin@class-news.example', RoleKey.SchoolAdmin),
        teacher: await mk('teacher@class-news.example', RoleKey.Teacher),
        parent: await mk('parent@class-news.example', RoleKey.Parent),
        otherParent: await mk('other@class-news.example', RoleKey.Parent),
        studentUser: await mk('student@class-news.example', RoleKey.Student),
      };
    });
    adminToken = await login('admin@class-news.example');
    teacherToken = await login('teacher@class-news.example');
    parentToken = await login('parent@class-news.example');
    otherParentToken = await login('other@class-news.example');
    studentToken = await login('student@class-news.example');

    const school = await http()
      .post('/api/v1/schools')
      .set(auth(adminToken))
      .send({ nameEn: 'Sabilah', nameAr: 'السابلة', timezone: 'Asia/Amman' })
      .expect(201);
    const campus = await http()
      .post('/api/v1/campuses')
      .set(auth(adminToken))
      .send({ schoolId: school.body.id, nameEn: 'Main', nameAr: 'الرئيسي', isMain: true })
      .expect(201);
    gradeId = (
      await http()
        .post('/api/v1/grades')
        .set(auth(adminToken))
        .send({ campusId: campus.body.id, nameEn: 'Grade 2', nameAr: 'الثاني', level: 2 })
        .expect(201)
    ).body.id;
    const section = async (name: string) =>
      (
        await http()
          .post('/api/v1/sections')
          .set(auth(adminToken))
          .send({ gradeId, name })
          .expect(201)
      ).body.id as string;
    sectionA = await section('A');
    sectionB = await section('B');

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
      const mkParent = (userId: string, first: string) =>
        tx.parent.create({
          data: {
            tenantId: TENANT,
            userId,
            firstNameEn: first,
            lastNameEn: 'S',
            firstNameAr: first,
            lastNameAr: 'س',
          },
        });
      const parent = await mkParent(users.parent, 'Mona');
      const other = await mkParent(users.otherParent, 'Sami');
      await tx.parentStudent.create({
        data: {
          tenantId: TENANT,
          parentId: parent.id,
          studentId: studentA,
          relation: 'MOTHER',
          isPrimary: true,
        },
      });
      await tx.parentStudent.create({
        data: {
          tenantId: TENANT,
          parentId: other.id,
          studentId: studentB,
          relation: 'FATHER',
          isPrimary: true,
        },
      });
    });
  });

  afterAll(async () => {
    await withPlatform(prisma, (tx) => tx.tenant.delete({ where: { id: TENANT } }));
    await app.close();
  });

  const parentInbox = async (token: string) =>
    (await http().get('/api/v1/notifications/me').set(auth(token)).expect(200)).body as Array<{
      title: string;
      body: string;
    }>;

  const today = isoInDays(0);

  it('keeps a saved summary from students and parents until it is sent', async () => {
    const res = await http()
      .post('/api/v1/class-days')
      .set(auth(adminToken))
      .send({
        date: today,
        sectionIds: [sectionA],
        entries: [{ subject: 'Mathematics', text: 'Study and solve student book pages 91 and 92' }],
      })
      .expect(201);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].sentAt).toBeNull();

    const seen = await http().get('/api/v1/me/class-days').set(auth(studentToken)).expect(200);
    expect(seen.body).toEqual([]);
  });

  it('sends once to the chosen class: its student and parent read it, one alert each', async () => {
    const send = () =>
      http()
        .post('/api/v1/class-days')
        .set(auth(adminToken))
        .send({
          date: today,
          sectionIds: [sectionA],
          entries: [
            { subject: 'Mathematics', text: 'Study and solve student book pages 91 and 92' },
            { subject: 'Arabic', text: 'Booklet pages 24 to 26' },
          ],
          noteToParents: 'Handwriting medals this week',
          send: true,
        })
        .expect(201);
    const first = await send();
    expect(first.body[0].sentAt).not.toBeNull();
    expect(first.body[0].entries.map((e: { subject: string }) => e.subject)).toEqual([
      'Mathematics',
      'Arabic',
    ]);
    await send(); // saving again does not alert again

    const student = await http().get('/api/v1/me/class-days').set(auth(studentToken)).expect(200);
    expect(student.body).toHaveLength(1);
    expect(student.body[0].noteToParents).toBe('Handwriting medals this week');
    expect(student.body[0].section.name).toBe('A');

    const parent = await http()
      .get(`/api/v1/parent/class-days?studentId=${studentA}`)
      .set(auth(parentToken))
      .expect(200);
    expect(parent.body).toHaveLength(1);

    const alerts = (await parentInbox(parentToken)).filter((n) =>
      n.title.startsWith('Today in class'),
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.body).toContain('Mathematics: Study and solve');
  });

  it('does not reach other classes, or another family’s child', async () => {
    const other = await http()
      .get(`/api/v1/parent/class-days?studentId=${studentB}`)
      .set(auth(otherParentToken))
      .expect(200);
    expect(other.body).toEqual([]);
    expect(
      (await parentInbox(otherParentToken)).some((n) => n.title.startsWith('Today in class')),
    ).toBe(false);
    await http()
      .get(`/api/v1/parent/class-days?studentId=${studentB}`)
      .set(auth(parentToken))
      .expect(403);
  });

  it('lets only the office write summaries and exam schedules', async () => {
    await http()
      .post('/api/v1/class-days')
      .set(auth(teacherToken))
      .send({ date: today, sectionIds: [sectionA], entries: [], send: true })
      .expect(403);
    await http()
      .post('/api/v1/exam-schedules')
      .set(auth(parentToken))
      .send({ gradeId, title: 'x', entries: [] })
      .expect(403);
  });

  it('refuses to send an empty summary', async () => {
    await http()
      .post('/api/v1/class-days')
      .set(auth(adminToken))
      .send({ date: isoInDays(1), sectionIds: [sectionB], entries: [], send: true })
      .expect(400);
  });

  it('publishes an exam schedule to every class of the grade, once', async () => {
    const created = await http()
      .post('/api/v1/exam-schedules')
      .set(auth(adminToken))
      .send({
        gradeId,
        title: 'First term final exams',
        entries: [
          { date: isoInDays(3), subject: 'Science', material: 'Pages 28 to 58' },
          { date: isoInDays(5), subject: 'Mathematics', material: 'Student book pages 42 to 92' },
        ],
      })
      .expect(201);
    expect(created.body.publishedAt).toBeNull();
    // Not published yet: nobody sees it.
    expect((await http().get('/api/v1/me/exams').set(auth(studentToken)).expect(200)).body).toEqual(
      [],
    );

    await http()
      .post(`/api/v1/exam-schedules/${created.body.id}/publish`)
      .set(auth(adminToken))
      .expect(201);
    await http()
      .post(`/api/v1/exam-schedules/${created.body.id}/publish`)
      .set(auth(adminToken))
      .expect(201);

    const mine = await http().get('/api/v1/me/exams').set(auth(studentToken)).expect(200);
    expect(mine.body).toHaveLength(1);
    expect(mine.body[0].entries.map((e: { subject: string }) => e.subject)).toEqual([
      'Science',
      'Mathematics',
    ]);
    const otherClass = await http()
      .get(`/api/v1/parent/exams?studentId=${studentB}`)
      .set(auth(otherParentToken))
      .expect(200);
    expect(otherClass.body).toHaveLength(1);
    for (const token of [parentToken, otherParentToken]) {
      const alerts = (await parentInbox(token)).filter((n) => n.title === 'First term final exams');
      expect(alerts).toHaveLength(1);
    }
  });

  it('hides a schedule whose exams are all over, and a deleted one', async () => {
    const past = await http()
      .post('/api/v1/exam-schedules')
      .set(auth(adminToken))
      .send({
        gradeId,
        title: 'Old exams',
        entries: [{ date: isoInDays(-10), subject: 'Art', material: 'Drawing' }],
      })
      .expect(201);
    await http()
      .post(`/api/v1/exam-schedules/${past.body.id}/publish`)
      .set(auth(adminToken))
      .expect(201);
    const mine = await http().get('/api/v1/me/exams').set(auth(studentToken)).expect(200);
    expect(mine.body.map((s: { title: string }) => s.title)).toEqual(['First term final exams']);

    const all = await http()
      .get(`/api/v1/exam-schedules?gradeId=${gradeId}`)
      .set(auth(adminToken))
      .expect(200);
    const current = all.body.find((s: { title: string }) => s.title === 'First term final exams');
    await http().delete(`/api/v1/exam-schedules/${current.id}`).set(auth(adminToken)).expect(204);
    expect((await http().get('/api/v1/me/exams').set(auth(studentToken)).expect(200)).body).toEqual(
      [],
    );
    // Its alert left the families' inboxes too.
    for (const token of [parentToken, otherParentToken]) {
      const alerts = (await parentInbox(token)).filter((n) => n.title === 'First term final exams');
      expect(alerts).toHaveLength(0);
    }
  });

  it('keeps a published schedule in its grade', async () => {
    const { campusId } = await withPlatform(prisma, (tx) =>
      tx.grade.findUniqueOrThrow({ where: { id: gradeId }, select: { campusId: true } }),
    );
    const otherGrade = (
      await http()
        .post('/api/v1/grades')
        .set(auth(adminToken))
        .send({ campusId, nameEn: 'Grade 3', nameAr: 'الثالث', level: 3 })
        .expect(201)
    ).body.id as string;
    const body = (g: string) => ({
      gradeId: g,
      title: 'Second term exams',
      entries: [{ date: isoInDays(4), subject: 'Science', material: 'Pages 1 to 10' }],
    });
    const created = await http()
      .post('/api/v1/exam-schedules')
      .set(auth(adminToken))
      .send(body(gradeId))
      .expect(201);
    // A draft can still move.
    await http()
      .put(`/api/v1/exam-schedules/${created.body.id}`)
      .set(auth(adminToken))
      .send(body(otherGrade))
      .expect(200);
    await http()
      .put(`/api/v1/exam-schedules/${created.body.id}`)
      .set(auth(adminToken))
      .send(body(gradeId))
      .expect(200);
    await http()
      .post(`/api/v1/exam-schedules/${created.body.id}/publish`)
      .set(auth(adminToken))
      .expect(201);
    await http()
      .put(`/api/v1/exam-schedules/${created.body.id}`)
      .set(auth(adminToken))
      .send(body(otherGrade))
      .expect(409);
  });

  it('archives a sent summary’s alerts when it is deleted, and skips removed parents', async () => {
    // The other family's parent is removed from the school.
    await withPlatform(prisma, (tx) =>
      tx.parent.updateMany({
        where: { tenantId: TENANT, firstNameEn: 'Sami' },
        data: { deletedAt: new Date() },
      }),
    );
    const sent = await http()
      .post('/api/v1/class-days')
      .set(auth(adminToken))
      .send({
        date: isoInDays(-1),
        sectionIds: [sectionB],
        entries: [{ subject: 'Science', text: 'Activity page 12' }],
        send: true,
      })
      .expect(201);
    const sentTitle = (n: { title: string }) =>
      n.title.startsWith('Today in class') && n.title.endsWith('B');
    expect((await parentInbox(otherParentToken)).filter(sentTitle)).toHaveLength(0);
    const rows = await withPlatform(prisma, (tx) =>
      tx.notification.count({
        where: { tenantId: TENANT, data: { path: ['classDayId'], equals: sent.body[0].id } },
      }),
    );
    expect(rows).toBe(0);

    // Back in the school: a new summary reaches them; deleting it takes the alert away.
    await withPlatform(prisma, (tx) =>
      tx.parent.updateMany({
        where: { tenantId: TENANT, firstNameEn: 'Sami' },
        data: { deletedAt: null },
      }),
    );
    const again = await http()
      .post('/api/v1/class-days')
      .set(auth(adminToken))
      .send({
        date: isoInDays(-2),
        sectionIds: [sectionB],
        entries: [{ subject: 'Arabic', text: 'Booklet page 30' }],
        send: true,
      })
      .expect(201);
    expect((await parentInbox(otherParentToken)).filter(sentTitle)).toHaveLength(1);
    await http().delete(`/api/v1/class-days/${again.body[0].id}`).set(auth(adminToken)).expect(204);
    expect((await parentInbox(otherParentToken)).filter(sentTitle)).toHaveLength(0);
  });
});
