/**
 * End-to-end tests for Academics against a real PostgreSQL: homework (+ S3 attachment
 * presign/confirm), behavior logs, the grade import engine (idempotent) + report
 * (parent/student view), and RBAC.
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

const TENANT = 'cccc3333-cccc-3333-cccc-333333333333';
const PASSWORD = 'Sup3rSecret!';

describe('Academics (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  let parentToken: string;
  let sectionId: string;
  let studentId: string;
  let gradeId: string;
  let campusId: string;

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
      await tx.tenant.create({ data: { id: TENANT, name: 'ac', slug: 'ac', status: 'ACTIVE' } });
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
      gradeId = grade.id;
      campusId = campus.id;
      const section = await tx.section.create({
        data: { tenantId: TENANT, gradeId: grade.id, name: 'A' },
      });
      sectionId = section.id;
      const student = await tx.student.create({
        data: {
          tenantId: TENANT,
          firstNameEn: 'Lina',
          lastNameEn: 'H',
          firstNameAr: 'لينا',
          lastNameAr: 'ح',
          sectionId,
          qrCode: `QR-${TENANT}`,
        },
      });
      studentId = student.id;

      const admin = await tx.user.create({
        data: {
          tenantId: TENANT,
          email: 'admin@ac.example',
          status: 'ACTIVE',
          passwordHash: hash,
          mustChangePassword: false,
        },
      });
      await rbac.assignRole(tx, TENANT, admin.id, RoleKey.SchoolAdmin);
      const parent = await tx.user.create({
        data: {
          tenantId: TENANT,
          email: 'parent@ac.example',
          status: 'ACTIVE',
          passwordHash: hash,
          mustChangePassword: false,
        },
      });
      await rbac.assignRole(tx, TENANT, parent.id, RoleKey.Parent);
      // Parents read only their own children's records, so link this parent to the student.
      const profile = await tx.parent.create({
        data: {
          tenantId: TENANT,
          userId: parent.id,
          firstNameEn: 'Huda',
          lastNameEn: 'H',
          firstNameAr: 'هدى',
          lastNameAr: 'ح',
        },
      });
      await tx.parentStudent.create({
        data: { tenantId: TENANT, parentId: profile.id, studentId, relation: 'MOTHER' },
      });
    });

    adminToken = await login('admin@ac.example');
    parentToken = await login('parent@ac.example');
  });

  afterAll(async () => {
    await withPlatform(prisma, (tx) => tx.tenant.delete({ where: { id: TENANT } }));
    await app.close();
  });

  async function login(email: string): Promise<string> {
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD, tenantSlug: 'ac' })
      .expect(200);
    return res.body.accessToken as string;
  }

  it('creates homework and presigns + confirms an attachment', async () => {
    const hw = await http()
      .post('/api/v1/homework')
      .set(auth(adminToken))
      .send({ sectionId, subject: 'Math', title: 'Ch3', dueDate: '2025-09-14' })
      .expect(201);

    const presign = await http()
      .post(`/api/v1/homework/${hw.body.id}/attachments/presign`)
      .set(auth(adminToken))
      .send({ fileName: 'work.pdf', contentType: 'application/pdf', size: 1024 })
      .expect(200);
    expect(presign.body.uploadUrl).toContain(presign.body.fileKey);

    await http()
      .post(`/api/v1/homework/${hw.body.id}/attachments`)
      .set(auth(adminToken))
      .send({
        fileName: 'work.pdf',
        fileKey: presign.body.fileKey,
        contentType: 'application/pdf',
        size: 1024,
      })
      .expect(201);

    const attachments = await http()
      .get(`/api/v1/homework/${hw.body.id}/attachments`)
      .set(auth(adminToken))
      .expect(200);
    expect(attachments.body).toHaveLength(1);
    expect(attachments.body[0].downloadUrl).toBeDefined();
  });

  it('records a behavior log and a Parent can read it', async () => {
    await http()
      .post('/api/v1/behavior')
      .set(auth(adminToken))
      .send({ studentId, type: 'POSITIVE', title: 'Helped a peer', points: 5, date: '2025-09-07' })
      .expect(201);

    const list = await http()
      .get(`/api/v1/behavior?studentId=${studentId}`)
      .set(auth(parentToken)) // Parent has behavior:read
      .expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].type).toBe('POSITIVE');
  });

  it('imports grades from CSV idempotently and builds a report', async () => {
    const csv = [
      'studentId,subject,assessment,score,maxScore',
      `${studentId},Math,Midterm,80,100`,
      `${studentId},Math,Quiz1,18,20`,
      `${studentId},Science,Midterm,45,50`,
      `,Bad,Row,1,10`,
    ].join('\n');

    const first = await http()
      .post('/api/v1/grade-records/import')
      .set(auth(adminToken))
      .send({ csv })
      .expect(201);
    expect(first.body.imported).toBe(3);
    expect(first.body.failed).toHaveLength(1);

    // Re-import with an updated score → idempotent (no duplicate), value updated.
    const csv2 = [
      'studentId,subject,assessment,score,maxScore',
      `${studentId},Math,Midterm,90,100`,
    ].join('\n');
    await http()
      .post('/api/v1/grade-records/import')
      .set(auth(adminToken))
      .send({ csv: csv2 })
      .expect(201);

    const grades = await http()
      .get(`/api/v1/grade-records?studentId=${studentId}`)
      .set(auth(adminToken))
      .expect(200);
    expect(grades.body).toHaveLength(3); // still 3, not 4

    const report = await http()
      .get(`/api/v1/grade-records/students/${studentId}/report`)
      .set(auth(parentToken)) // Parent has grade:read
      .expect(200);
    const math = report.body.subjects.find((s: { subject: string }) => s.subject === 'Math');
    // Math: Midterm 90/100 = 90%, Quiz1 18/20 = 90% → avg 90
    expect(math.averagePercent).toBe(90);
    expect(report.body.overallPercent).toBe(90); // Math 90, Science 90
  });

  it('sets which exams a grade has and the mark each is out of (Settings > Exams)', async () => {
    const before = await http()
      .get(`/api/v1/exam-setup?campusId=${campusId}`)
      .set(auth(adminToken))
      .expect(200);
    expect(before.body.grades).toHaveLength(1);
    expect(before.body.grades[0]).toMatchObject({ id: gradeId, setUp: false });
    expect(before.body.grades[0].exams.map((e: { kind: string }) => e.kind)).toEqual([
      'FIRST_MONTH',
      'SECOND_MONTH',
      'PARTICIPATION',
      'FINAL',
    ]);

    const exams = [
      { kind: 'FIRST_MONTH', enabled: true, maxMark: 20 },
      { kind: 'SECOND_MONTH', enabled: false, maxMark: 20 },
      { kind: 'PARTICIPATION', enabled: true, maxMark: 20 },
      { kind: 'FINAL', enabled: true, maxMark: 40 },
    ];
    const setup = { grades: [{ gradeId, exams }] };
    // Parents cannot change it; a grade named twice or an exam missing is refused.
    await http().put('/api/v1/exam-setup').set(auth(parentToken)).send(setup).expect(403);
    await http()
      .put('/api/v1/exam-setup')
      .set(auth(adminToken))
      .send({
        grades: [
          { gradeId, exams },
          { gradeId, exams },
        ],
      })
      .expect(400);
    await http()
      .put('/api/v1/exam-setup')
      .set(auth(adminToken))
      .send({
        grades: [{ gradeId, exams: [...exams.slice(0, 3), exams[0]] }],
      })
      .expect(400);
    await http().put('/api/v1/exam-setup').set(auth(adminToken)).send(setup).expect(200);

    const after = await http()
      .get(`/api/v1/exam-setup?campusId=${campusId}`)
      .set(auth(adminToken))
      .expect(200);
    expect(after.body.grades[0]).toMatchObject({ setUp: true, exams });

    const semesterId = await withPlatform(prisma, async (tx) => {
      const year = await tx.academicYear.create({
        data: {
          tenantId: TENANT,
          campusId,
          name: '2026/2027',
          startDate: new Date('2026-09-01'),
          endDate: new Date('2027-06-30'),
        },
      });
      const semester = await tx.semester.create({
        data: {
          tenantId: TENANT,
          academicYearId: year.id,
          name: 'First semester',
          sequence: 1,
          startDate: new Date('2026-09-01'),
          endDate: new Date('2027-01-15'),
        },
      });
      return semester.id;
    });

    // A named mark, a switched-off exam or a missing semester is refused; the exam sets the max.
    await http()
      .post('/api/v1/grade-records')
      .set(auth(adminToken))
      .send({ studentId, subject: 'Arabic', assessment: 'Quiz', score: 5, maxScore: 10 })
      .expect(400);
    await http()
      .post('/api/v1/grade-records')
      .set(auth(adminToken))
      .send({ studentId, subject: 'Arabic', examKind: 'SECOND_MONTH', score: 5, semesterId })
      .expect(400);
    await http()
      .post('/api/v1/grade-records')
      .set(auth(adminToken))
      .send({ studentId, subject: 'Arabic', examKind: 'FINAL', score: 35 })
      .expect(400);
    await http()
      .post('/api/v1/grade-records')
      .set(auth(adminToken))
      .send({ studentId, subject: 'Arabic', examKind: 'FIRST_MONTH', score: 21, semesterId })
      .expect(400);
    const created = await http()
      .post('/api/v1/grade-records')
      .set(auth(adminToken))
      .send({
        studentId,
        subject: 'Arabic',
        examKind: 'FINAL',
        score: 35,
        maxScore: 100,
        semesterId,
      })
      .expect(201);
    expect(created.body).toMatchObject({ assessment: 'Final exam', examKind: 'FINAL' });
    expect(Number(created.body.maxScore)).toBe(40);

    const imported = await http()
      .post('/api/v1/grade-records/import')
      .set(auth(adminToken))
      .send({
        csv: [
          'studentId,subject,assessment,score,maxScore,semesterId,examKind',
          `${studentId},Arabic,,18,,${semesterId},first_month`,
          `${studentId},Arabic,Quiz,5,10,${semesterId},`,
          `${studentId},Arabic,,5,,${semesterId},SECOND_MONTH`,
          `${studentId},Arabic,,5,,${semesterId},MIDTERM`,
        ].join('\n'),
      })
      .expect(201);
    expect(imported.body.imported).toBe(1);
    expect(imported.body.failed).toHaveLength(3);

    const report = await http()
      .get(`/api/v1/grade-records/students/${studentId}/report?semesterId=${semesterId}`)
      .set(auth(parentToken))
      .expect(200);
    expect(report.body.exams).toEqual([
      { kind: 'FIRST_MONTH', maxMark: 20 },
      { kind: 'PARTICIPATION', maxMark: 20 },
      { kind: 'FINAL', maxMark: 40 },
    ]);
    const arabic = report.body.subjects.find((s: { subject: string }) => s.subject === 'Arabic');
    // 18/20 + 35/40 = 53/60, first month listed before the final.
    expect(arabic).toMatchObject({ totalScore: 53, totalMax: 60, averagePercent: 88.33 });
    expect(arabic.marks.map((m: { examKind: string }) => m.examKind)).toEqual([
      'FIRST_MONTH',
      'FINAL',
    ]);
    // Each mark carries its semester's name, for the apps' term switch.
    expect(arabic.marks[0]).toMatchObject({ semesterName: 'First semester' });

    // A semester of another campus's school year is refused.
    const otherSemesterId = await withPlatform(prisma, async (tx) => {
      const school = await tx.school.findFirstOrThrow({ where: { tenantId: TENANT } });
      const campus = await tx.campus.create({
        data: { tenantId: TENANT, schoolId: school.id, nameEn: 'C2', nameAr: 'C2' },
      });
      const year = await tx.academicYear.create({
        data: {
          tenantId: TENANT,
          campusId: campus.id,
          name: '2026/2027',
          startDate: new Date('2026-09-01'),
          endDate: new Date('2027-06-30'),
        },
      });
      return (
        await tx.semester.create({
          data: {
            tenantId: TENANT,
            academicYearId: year.id,
            name: 'S1',
            sequence: 1,
            startDate: new Date('2026-09-01'),
            endDate: new Date('2027-01-15'),
          },
        })
      ).id;
    });
    await http()
      .post('/api/v1/grade-records')
      .set(auth(adminToken))
      .send({
        studentId,
        subject: 'Arabic',
        examKind: 'PARTICIPATION',
        score: 10,
        semesterId: otherSemesterId,
      })
      .expect(400);

    // "Out of" cannot drop below a mark already saved (18 of 20 for the first month exam).
    const withExams = (changes: Record<string, Partial<(typeof exams)[number]>>) => ({
      grades: [{ gradeId, exams: exams.map((e) => ({ ...e, ...(changes[e.kind] ?? {}) })) }],
    });
    await http()
      .put('/api/v1/exam-setup')
      .set(auth(adminToken))
      .send(withExams({ FIRST_MONTH: { maxMark: 15 } }))
      .expect(400);

    // An exam turned off no longer counts toward the total parents see.
    await http()
      .put('/api/v1/exam-setup')
      .set(auth(adminToken))
      .send(withExams({ FINAL: { enabled: false } }))
      .expect(200);
    const later = await http()
      .get(`/api/v1/grade-records/students/${studentId}/report?semesterId=${semesterId}`)
      .set(auth(parentToken))
      .expect(200);
    expect(
      later.body.subjects.find((s: { subject: string }) => s.subject === 'Arabic'),
    ).toMatchObject({ totalScore: 18, totalMax: 20, averagePercent: 90 });
  });

  it('enforces permissions (Parent cannot create homework)', async () => {
    await http()
      .post('/api/v1/homework')
      .set(auth(parentToken))
      .send({ sectionId, subject: 'Math', title: 'X', dueDate: '2025-09-14' })
      .expect(403);
  });
});
