/**
 * App access, end to end against a real PostgreSQL (School walkthrough 29 Nov 2026, C-1 and C-2):
 * a school gives a parent, a student or a staff member access to the apps, and the account is
 * connected to their record, which is what the parent app, the student app, the teacher app and
 * staff self-service look people up by. Staff of a school that signs in with Munaxa get no School
 * password: Identity is asked to invite them (its endpoint is stubbed here), and a temporary School
 * password is discarded the first time they sign in with Munaxa. A record is connected on the
 * users page only when the admin confirms it, and Forgot password sends those staff nothing.
 */
import { createSign, generateKeyPairSync } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { ValidationPipe, VersioningType, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { RoleKey } from '@school/domain';
import type { PrismaService } from '../src/prisma/prisma.service';
import type { withPlatform as WithPlatform } from '../src/prisma/tenant.helpers';

const TENANT_ID = '77777777-7777-4777-8777-777777777777';
const SLUG = 'app-access-e2e';
const ADMIN_EMAIL = 'admin@app-access.example';
const PASSWORD = 'Sup3rSecret!';
const ISSUER = 'https://id.test.munaxa.com';
const CLIENT_ID = 'school-app-access-e2e';
const SECRET = 'd'.repeat(43);

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });

Object.assign(process.env, {
  IDENTITY_SIGN_IN: 'enabled',
  // Emergency: the School admin below may still use a password, every other staff member may not.
  STAFF_PASSWORD_SIGN_IN: 'emergency',
  IDENTITY_ISSUER: ISSUER,
  IDENTITY_SIGN_IN_REDIRECT_URI: 'https://school.test.munaxa.com/api/v1/auth/identity/callback',
  IDENTITY_SIGN_IN_CLIENTS: `${SLUG}|${CLIENT_ID}|${SLUG}`,
  IDENTITY_SIGN_IN_CLIENT_SECRETS: `${CLIENT_ID}=${SECRET}`,
  IDENTITY_PUBLIC_KEYS: JSON.stringify([
    { kid: 'k1', publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString() },
  ]),
});

const b64 = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');

function idToken(subject: string, nonce: string, email: string): string {
  const now = Math.floor(Date.now() / 1_000);
  const input = `${b64({ alg: 'ES256', typ: 'JWT', kid: 'k1' })}.${b64({
    iss: ISSUER,
    sub: subject,
    aud: CLIENT_ID,
    exp: now + 300,
    iat: now,
    nonce,
    email,
    email_verified: true,
    org: SLUG,
    amr: ['pwd'],
  })}`;
  const signature = createSign('SHA256')
    .update(input)
    .sign({ key: privateKey, dsaEncoding: 'ieee-p1363' })
    .toString('base64url');
  return `${input}.${signature}`;
}

const cookieHeader = (setCookie: string[] | string | undefined): string[] =>
  (Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : []).map(
    (c) => c.split(';')[0] ?? '',
  );

describe('App access (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let withPlatform: typeof WithPlatform;
  let adminToken: string;
  let parentId: string;
  let autoParentId: string;
  let studentId: string;
  let teacherEmployeeId: string;
  let clerkEmployeeId: string;
  let receptionistRoleId: string;
  let salaryViewerRoleId: string;
  let parentRoleId: string;
  const realFetch = global.fetch;
  const invitations: { url: string; authorization: string; email: string }[] = [];

  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  /** Identity's accounts endpoint, as School calls it: records the call, answers `result`. */
  const identityAnswers = (result: string) => {
    global.fetch = jest.fn((url: string | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const body = typeof init?.body === 'string' ? init.body : '{}';
      invitations.push({
        url: String(url),
        authorization: headers.authorization ?? '',
        email: (JSON.parse(body) as { email: string }).email,
      });
      return Promise.resolve({
        ok: true,
        status: 201,
        json: () => Promise.resolve({ result, sub: 'identity-sub' }),
      } as Response);
    }) as typeof fetch;
  };

  async function login(email: string, password: string): Promise<request.Response> {
    return http().post('/api/v1/auth/login').send({ email, password, tenantSlug: SLUG });
  }

  /** A family member's first sign-in: the temporary password, changed, then signed in again. */
  async function firstSignIn(email: string, temporaryPassword: string): Promise<string> {
    const first = await login(email, temporaryPassword);
    expect(first.status).toBe(200);
    expect(first.body.mustChangePassword).toBe(true);
    const chosen = 'Ch0sen-Passw0rd!';
    await http()
      .post('/api/v1/auth/password/change')
      .set(auth(first.body.accessToken as string))
      .send({ currentPassword: temporaryPassword, newPassword: chosen })
      .expect((r) => expect([200, 201, 204]).toContain(r.status));
    const second = await login(email, chosen);
    expect(second.status).toBe(200);
    return second.body.accessToken as string;
  }

  async function signInWithMunaxa(subject: string, email: string) {
    const start = await http().get('/api/v1/auth/identity/start').query({ school: SLUG });
    const authorize = new URL(start.headers.location as string);
    const state = authorize.searchParams.get('state') ?? '';
    const nonce = authorize.searchParams.get('nonce') ?? '';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id_token: idToken(subject, nonce, email) }),
    });
    return http()
      .get('/api/v1/auth/identity/callback')
      .query({ code: 'the-code', state })
      .set('Cookie', cookieHeader(start.headers['set-cookie']));
  }

  const userByEmail = (email: string) =>
    withPlatform(prisma, (tx) => tx.user.findFirst({ where: { tenantId: TENANT_ID, email } }));

  beforeAll(async () => {
    const { AppModule } = await import('../src/app.module');
    ({ withPlatform } = await import('../src/prisma/tenant.helpers'));
    const prismaModule = await import('../src/prisma/prisma.service');
    const { RbacService } = await import('../src/auth/services/rbac.service');
    const { PasswordService } = await import('../src/auth/services/password.service');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    const cookieParser = (await import('cookie-parser')).default;
    app.use(cookieParser());
    await app.init();

    prisma = moduleRef.get(prismaModule.PrismaService);
    const rbac = moduleRef.get(RbacService);
    const passwords = moduleRef.get(PasswordService);
    await withPlatform(prisma, async (tx) => {
      await tx.tenant.deleteMany({ where: { id: TENANT_ID } });
      await tx.tenant.create({
        data: { id: TENANT_ID, name: 'App access E2E', slug: SLUG, status: 'ACTIVE' },
      });
      await rbac.provisionTenantRoles(tx, TENANT_ID);
      const admin = await tx.user.create({
        data: {
          tenantId: TENANT_ID,
          email: ADMIN_EMAIL,
          status: 'ACTIVE',
          mustChangePassword: false,
          passwordHash: await passwords.hash(PASSWORD),
        },
      });
      await rbac.assignRole(tx, TENANT_ID, admin.id, RoleKey.SchoolAdmin);
      receptionistRoleId = (
        await tx.role.findFirstOrThrow({ where: { tenantId: TENANT_ID, key: 'Receptionist' } })
      ).id;
      parentRoleId = (
        await tx.role.findFirstOrThrow({ where: { tenantId: TENANT_ID, key: 'Parent' } })
      ).id;
      salaryViewerRoleId = (
        await tx.role.findFirstOrThrow({ where: { tenantId: TENANT_ID, key: 'SalaryViewer' } })
      ).id;

      const names = { firstNameAr: 'اسم', lastNameAr: 'عائلة' };
      const parent = await tx.parent.create({
        data: {
          tenantId: TENANT_ID,
          firstNameEn: 'Huda',
          lastNameEn: 'Parent',
          email: 'Huda.Parent@app-access.example',
          ...names,
        },
      });
      parentId = parent.id;
      autoParentId = (
        await tx.parent.create({
          data: {
            tenantId: TENANT_ID,
            firstNameEn: 'Omar',
            lastNameEn: 'Parent',
            email: 'omar@app-access.example',
            ...names,
          },
        })
      ).id;
      const children: string[] = [];
      for (const n of [1, 2]) {
        const student = await tx.student.create({
          data: {
            tenantId: TENANT_ID,
            firstNameEn: `Child${n}`,
            lastNameEn: 'Parent',
            qrCode: `app-access-qr-${n}`,
            ...names,
          },
        });
        children.push(student.id);
      }
      studentId = children[0]!;
      await tx.parentStudent.createMany({
        data: children.map((id, index) => ({
          tenantId: TENANT_ID,
          parentId: parent.id,
          studentId: id,
          relation: 'MOTHER' as const,
          isPrimary: index === 0,
        })),
      });

      const teacherEmployee = await tx.employee.create({
        data: {
          tenantId: TENANT_ID,
          firstNameEn: 'Tariq',
          lastNameEn: 'Teacher',
          jobTitle: 'Teacher',
          personalEmail: 'tariq@app-access.example',
          ...names,
        },
      });
      teacherEmployeeId = teacherEmployee.id;
      await tx.teacher.create({
        data: {
          tenantId: TENANT_ID,
          employeeId: teacherEmployee.id,
          firstNameEn: 'Tariq',
          lastNameEn: 'Teacher',
          ...names,
        },
      });
      clerkEmployeeId = (
        await tx.employee.create({
          data: {
            tenantId: TENANT_ID,
            firstNameEn: 'Lina',
            lastNameEn: 'Clerk',
            jobTitle: 'Receptionist',
            personalEmail: 'lina@app-access.example',
            ...names,
          },
        })
      ).id;
    });

    const res = await login(ADMIN_EMAIL, PASSWORD);
    expect(res.status).toBe(200);
    adminToken = res.body.accessToken as string;
  });

  afterAll(async () => {
    global.fetch = realFetch;
    await withPlatform(prisma, (tx) => tx.tenant.delete({ where: { id: TENANT_ID } }));
    await app.close();
  });

  afterEach(() => {
    global.fetch = realFetch;
  });

  it('gives a parent the parent app: the account sees their children', async () => {
    const res = await http()
      .post(`/api/v1/users/app-access/parents/${parentId}`)
      .set(auth(adminToken))
      .send({});
    expect(res.status).toBe(201);
    expect(res.body.created).toBe(true);
    expect(res.body.email).toBe('huda.parent@app-access.example');
    expect(res.body.temporaryPassword).toEqual(expect.any(String));
    expect(res.body.munaxaInvitation).toBeUndefined();

    const token = await firstSignIn('huda.parent@app-access.example', res.body.temporaryPassword);
    const children = await http().get('/api/v1/parent/children').set(auth(token));
    expect(children.status).toBe(200);
    expect(children.body).toHaveLength(2);

    const again = await http()
      .post(`/api/v1/users/app-access/parents/${parentId}`)
      .set(auth(adminToken))
      .send({});
    expect(again.status).toBe(409);
  });

  it('gives a student the student app with the email the school enters', async () => {
    const missing = await http()
      .post(`/api/v1/users/app-access/students/${studentId}`)
      .set(auth(adminToken))
      .send({});
    expect(missing.status).toBe(400);

    const res = await http()
      .post(`/api/v1/users/app-access/students/${studentId}`)
      .set(auth(adminToken))
      .send({ email: 'child1@app-access.example' });
    expect(res.status).toBe(201);
    const token = await firstSignIn('child1@app-access.example', res.body.temporaryPassword);
    const dashboard = await http().get('/api/v1/me/dashboard').set(auth(token));
    expect(dashboard.status).toBe(200);
  });

  it('invites a teacher through Munaxa, with no School password, and connects the teacher record', async () => {
    identityAnswers('invited');
    const res = await http()
      .post(`/api/v1/users/app-access/employees/${teacherEmployeeId}`)
      .set(auth(adminToken))
      .send({});
    expect(res.status).toBe(201);
    expect(res.body.munaxaInvitation).toBe('invited');
    expect(res.body.temporaryPassword).toBeUndefined();
    expect(res.body.linked).toEqual(
      expect.arrayContaining([`employee:${teacherEmployeeId}`, expect.stringMatching(/^teacher:/)]),
    );

    const call = invitations.at(-1)!;
    expect(call.url).toBe(`${ISSUER}/api/auth/oidc/accounts`);
    expect(call.email).toBe('tariq@app-access.example');
    expect(Buffer.from(call.authorization.replace('Basic ', ''), 'base64').toString()).toBe(
      `${CLIENT_ID}:${SECRET}`,
    );

    const user = await userByEmail('tariq@app-access.example');
    expect(user?.passwordHash).toBeNull();
    expect(user?.status).toBe('INVITED');
    expect(user?.mustChangePassword).toBe(false);

    // First Munaxa sign-in: active, and the teacher app finds the teacher profile.
    const signedIn = await signInWithMunaxa('tariq-subject', 'tariq@app-access.example');
    expect(signedIn.status).toBe(200);
    expect(signedIn.text).toContain('url=/"');
    expect((await userByEmail('tariq@app-access.example'))?.status).toBe('ACTIVE');
    const cookies = cookieHeader(signedIn.headers['set-cookie']);
    const current = await http().get('/api/v1/schedule/teacher/current').set('Cookie', cookies);
    expect(current.status).toBe(200);
  });

  it('gives no Salary viewer role through app access (review N-2)', async () => {
    // Before the clerk has app access, so the refusal is the role and not the existing link.
    const res = await http()
      .post(`/api/v1/users/app-access/employees/${clerkEmployeeId}`)
      .set(auth(adminToken))
      .send({ roleIds: [receptionistRoleId, salaryViewerRoleId] });
    expect(res.status).toBe(403);
  });

  it('asks for a role for staff who do not teach', async () => {
    identityAnswers('invited');
    const none = await http()
      .post(`/api/v1/users/app-access/employees/${clerkEmployeeId}`)
      .set(auth(adminToken))
      .send({});
    expect(none.status).toBe(400);
    const res = await http()
      .post(`/api/v1/users/app-access/employees/${clerkEmployeeId}`)
      .set(auth(adminToken))
      .send({ roleIds: [receptionistRoleId] });
    expect(res.status).toBe(201);
    expect(res.body.munaxaInvitation).toBe('invited');
  });

  it('invites staff added on the users page, and can send the invitation again', async () => {
    identityAnswers('invited');
    const res = await http()
      .post('/api/v1/users')
      .set(auth(adminToken))
      .send({ email: 'front.desk@app-access.example', roleIds: [receptionistRoleId] });
    expect(res.status).toBe(201);
    expect(res.body.munaxaInvitation).toBe('invited');
    expect(res.body.temporaryPassword).toBeUndefined();
    expect(res.body.user.status).toBe('INVITED');
    expect(res.body.user.munaxaLinked).toBe(false);

    identityAnswers('reinvited');
    const again = await http()
      .post(`/api/v1/users/${res.body.user.id as string}/munaxa-invitation`)
      .set(auth(adminToken));
    expect(again.status).toBe(201);
    expect(again.body.munaxaInvitation).toBe('reinvited');
  });

  it('says when Identity could not send the invitation', async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError('fetch failed')) as typeof fetch;
    const res = await http()
      .post('/api/v1/users')
      .set(auth(adminToken))
      .send({ email: 'offline@app-access.example', roleIds: [receptionistRoleId] });
    expect(res.status).toBe(201);
    expect(res.body.munaxaInvitation).toBe('unavailable');
  });

  it('tells the admin when Identity sent an invitation moments ago, or could not make the account yet', async () => {
    const created = await http()
      .post('/api/v1/users')
      .set(auth(adminToken))
      .send({ email: 'busy.desk@app-access.example', roleIds: [receptionistRoleId] })
      .expect((r) => expect(r.status).toBe(201));
    const id = created.body.user.id as string;
    const answer = (status: number, error: string) => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status,
        json: () => Promise.resolve({ error }),
      }) as typeof fetch;
    };
    answer(429, 'invited_recently');
    const recently = await http()
      .post(`/api/v1/users/${id}/munaxa-invitation`)
      .set(auth(adminToken));
    expect(recently.body.munaxaInvitation).toBe('recently');
    answer(409, 'try_again');
    const race = await http().post(`/api/v1/users/${id}/munaxa-invitation`).set(auth(adminToken));
    expect(race.body.munaxaInvitation).toBe('unavailable');
    answer(409, 'domain_belongs_to_another_organisation');
    const elsewhere = await http()
      .post(`/api/v1/users/${id}/munaxa-invitation`)
      .set(auth(adminToken));
    expect(elsewhere.body.munaxaInvitation).toBe('refused');
  });

  it('connects a parent account made on the users page only to a record the admin confirmed', async () => {
    const candidates = await http()
      .post('/api/v1/users/link-candidates')
      .set(auth(adminToken))
      .send({ email: 'OMAR@app-access.example', roleIds: [parentRoleId] });
    expect(candidates.status).toBe(200);
    expect(candidates.body).toEqual([{ kind: 'parent', id: autoParentId, name: 'Omar Parent' }]);

    // Not confirmed: the account is made, nothing is connected (review L-4).
    const unconfirmed = await http()
      .post('/api/v1/users')
      .set(auth(adminToken))
      .send({ email: 'omar.two@app-access.example', roleIds: [parentRoleId] });
    expect(unconfirmed.status).toBe(201);
    expect(unconfirmed.body.linked).toEqual([]);

    // A confirmed id that is not a candidate for this email is ignored.
    const elsewhere = await http()
      .post('/api/v1/users')
      .set(auth(adminToken))
      .send({
        email: 'omar.three@app-access.example',
        roleIds: [parentRoleId],
        linkRecords: [`parent:${autoParentId}`],
      });
    expect(elsewhere.status).toBe(201);
    expect(elsewhere.body.linked).toEqual([]);

    const res = await http()
      .post('/api/v1/users')
      .set(auth(adminToken))
      .send({
        email: 'OMAR@app-access.example',
        roleIds: [parentRoleId],
        linkRecords: [`parent:${autoParentId}`],
      });
    expect(res.status).toBe(201);
    expect(res.body.temporaryPassword).toEqual(expect.any(String));
    expect(res.body.linked).toEqual([`parent:${autoParentId}`]);
  });

  it('sends no School password from Forgot password to staff who sign in with Munaxa', async () => {
    const email = 'munaxa.only@app-access.example';
    // The reset audit outlives the test tenant: count only this run's rows.
    const since = new Date();
    await withPlatform(prisma, async (tx) => {
      const user = await tx.user.create({
        data: {
          tenantId: TENANT_ID,
          email,
          status: 'ACTIVE',
          mustChangePassword: false,
          passwordHash: null,
        },
      });
      const role = await tx.role.findFirstOrThrow({
        where: { tenantId: TENANT_ID, key: 'Receptionist' },
      });
      await tx.userRole.create({ data: { tenantId: TENANT_ID, userId: user.id, roleId: role.id } });
    });
    const res = await http()
      .post('/api/v1/auth/password/reset/request')
      .send({ email, tenantSlug: SLUG });
    expect(res.status).toBe(202);
    const user = await userByEmail(email);
    expect(user?.passwordHash).toBeNull();
    expect(user?.mustChangePassword).toBe(false);
    const skipped = await withPlatform(prisma, (tx) =>
      tx.passwordResetAudit.count({
        where: { email, action: 'reset.skipped_munaxa', createdAt: { gte: since } },
      }),
    );
    expect(skipped).toBe(1);

    // A parent still gets a temporary School password.
    const parentEmail = 'omar.two@app-access.example';
    await http()
      .post('/api/v1/auth/password/reset/request')
      .send({ email: parentEmail, tenantSlug: SLUG })
      .expect(202);
    const parent = await userByEmail(parentEmail);
    expect(parent?.mustChangePassword).toBe(true);
    expect(parent?.passwordResetIssuedAt).not.toBeNull();
  });

  it('discards a temporary School password at the first Munaxa sign-in', async () => {
    const email = 'old.staff@app-access.example';
    await withPlatform(prisma, async (tx) => {
      const user = await tx.user.create({
        data: {
          tenantId: TENANT_ID,
          email,
          status: 'ACTIVE',
          mustChangePassword: true,
          passwordHash: 'scrypt$placeholder',
          passwordResetIssuedAt: new Date(),
        },
      });
      const role = await tx.role.findFirstOrThrow({
        where: { tenantId: TENANT_ID, key: 'Receptionist' },
      });
      await tx.userRole.create({ data: { tenantId: TENANT_ID, userId: user.id, roleId: role.id } });
    });
    const res = await signInWithMunaxa('old-staff-subject', email);
    expect(res.status).toBe(200);
    expect(res.text).toContain('url=/"');
    const user = await userByEmail(email);
    expect(user?.mustChangePassword).toBe(false);
    expect(user?.passwordHash).toBeNull();
  });
});
