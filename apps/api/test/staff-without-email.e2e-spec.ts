/**
 * Staff with no email, end to end against a real PostgreSQL (owner request, 2 Dec 2026; Identity
 * ADR-0015): a driver or an office helper is given access by the school's organisation and their
 * employee number, Identity is asked to add them with no address (stubbed here), the
 * administrator gives them a one-time setup code, and their Munaxa sign-in, which carries no email,
 * finds them by subject. Roles that run the school are refused for such an account.
 *
 * (Shares its set-up with the app access test:)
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

const TENANT_ID = '77777777-7777-4777-8777-777777777778';
const SLUG = 'no-email-e2e';
const ADMIN_EMAIL = 'admin@no-email.example';
const PASSWORD = 'Sup3rSecret!';
const ISSUER = 'https://id.test.munaxa.com';
const CLIENT_ID = 'school-no-email-e2e';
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

function idToken(subject: string, nonce: string, email?: string): string {
  const now = Math.floor(Date.now() / 1_000);
  const input = `${b64({ alg: 'ES256', typ: 'JWT', kid: 'k1' })}.${b64({
    iss: ISSUER,
    sub: subject,
    aud: CLIENT_ID,
    exp: now + 300,
    iat: now,
    nonce,
    ...(email === undefined ? { email_verified: false } : { email, email_verified: true }),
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

describe('Staff with no email (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let withPlatform: typeof WithPlatform;
  let adminToken: string;
  let driverEmployeeId: string;
  let unnumberedEmployeeId: string;
  let driverRoleId: string;
  let adminRoleId: string;
  const realFetch = global.fetch;
  const calls: { url: string; body: Record<string, unknown> }[] = [];

  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  /** Identity, as School calls it: records each call and answers with `status` and `body`. */
  const identityAnswers = (status: number, answer: Record<string, unknown>) => {
    global.fetch = jest.fn((url: string | URL, init?: RequestInit) => {
      calls.push({
        url: String(url),
        body: JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<
          string,
          unknown
        >,
      });
      return Promise.resolve({
        ok: status < 300,
        status,
        json: () => Promise.resolve(answer),
      } as Response);
    }) as typeof fetch;
  };

  async function signInWithMunaxa(subject: string) {
    const start = await http().get('/api/v1/auth/identity/start').query({ school: SLUG });
    const authorize = new URL(start.headers.location as string);
    const state = authorize.searchParams.get('state') ?? '';
    const nonce = authorize.searchParams.get('nonce') ?? '';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id_token: idToken(subject, nonce) }),
    });
    return http()
      .get('/api/v1/auth/identity/callback')
      .query({ code: 'the-code', state })
      .set('Cookie', cookieHeader(start.headers['set-cookie']));
  }

  const driverUser = () =>
    withPlatform(prisma, (tx) =>
      tx.employee
        .findUniqueOrThrow({ where: { id: driverEmployeeId }, select: { userId: true } })
        .then((employee) =>
          employee.userId === null ? null : tx.user.findUnique({ where: { id: employee.userId } }),
        ),
    );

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
        data: { id: TENANT_ID, name: 'No email E2E', slug: SLUG, status: 'ACTIVE' },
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
      driverRoleId = (
        await tx.role.findFirstOrThrow({ where: { tenantId: TENANT_ID, key: 'BusDriver' } })
      ).id;
      adminRoleId = (
        await tx.role.findFirstOrThrow({ where: { tenantId: TENANT_ID, key: 'SchoolAdmin' } })
      ).id;
      const names = { firstNameAr: 'اسم', lastNameAr: 'عائلة' };
      driverEmployeeId = (
        await tx.employee.create({
          data: {
            tenantId: TENANT_ID,
            firstNameEn: 'Sami',
            lastNameEn: 'Driver',
            jobTitle: 'Driver',
            employeeNumber: 'D-17',
            ...names,
          },
        })
      ).id;
      unnumberedEmployeeId = (
        await tx.employee.create({
          data: {
            tenantId: TENANT_ID,
            firstNameEn: 'Fadi',
            lastNameEn: 'Helper',
            jobTitle: 'Office helper',
            ...names,
          },
        })
      ).id;
    });

    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email: ADMIN_EMAIL, password: PASSWORD, tenantSlug: SLUG });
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

  it('refuses no email with an email, without a number, or with a role that runs the school', async () => {
    identityAnswers(201, { result: 'without-email', sub: 'never' });
    const grant = (employeeId: string, body: Record<string, unknown>) =>
      http()
        .post(`/api/v1/users/app-access/employees/${employeeId}`)
        .set(auth(adminToken))
        .send(body);
    expect(
      (await grant(driverEmployeeId, { withoutEmail: true, email: 'x@no-email.example' })).status,
    ).toBe(400);
    expect(
      (await grant(unnumberedEmployeeId, { withoutEmail: true, roleIds: [driverRoleId] })).status,
    ).toBe(400);
    const admin = await grant(driverEmployeeId, { withoutEmail: true, roleIds: [adminRoleId] });
    expect(admin.status).toBe(400);
    expect(admin.body.message).toContain('administration');
    expect(calls).toHaveLength(0);
    expect(await driverUser()).toBeNull();
  });

  it('adds a driver with no email at Munaxa by number and remembers the subject', async () => {
    identityAnswers(201, { result: 'without-email', sub: 'identity-driver' });
    const res = await http()
      .post(`/api/v1/users/app-access/employees/${driverEmployeeId}`)
      .set(auth(adminToken))
      .send({ withoutEmail: true, roleIds: [driverRoleId] });
    expect(res.status).toBe(201);
    expect(res.body.email).toBeNull();
    expect(res.body.employeeNumber).toBe('D-17');
    expect(res.body.munaxaWithoutEmail).toBe('added');
    expect(res.body.temporaryPassword).toBeUndefined();
    expect(res.body.munaxaInvitation).toBeUndefined();
    expect(calls.at(-1)?.url).toBe(`${ISSUER}/api/auth/oidc/accounts`);
    expect(calls.at(-1)?.body.employeeNumber).toBe('D-17');
    expect(calls.at(-1)?.body.email).toBeUndefined();

    const user = await driverUser();
    expect(user?.email).toBeNull();
    expect(user?.identitySubject).toBe('identity-driver');
    expect(user?.passwordHash).toBeNull();
    expect(user?.status).toBe('INVITED');

    // Adding again finds the same account at Identity and keeps the subject.
    identityAnswers(200, { result: 'without-email', sub: 'identity-driver' });
    const again = await http()
      .post(`/api/v1/users/${user!.id}/munaxa-without-email`)
      .set(auth(adminToken));
    expect(again.status).toBe(201);
    expect(again.body.munaxaWithoutEmail).toBe('added');
  });

  it('gives the administrator a one-time setup code, never stored or cached', async () => {
    const user = (await driverUser())!;
    identityAnswers(200, {
      sub: 'identity-driver',
      code: '12345678',
      expires_at: '2026-12-05T09:00:00.000Z',
      organisation: SLUG,
      employee_number: 'D-17',
    });
    const res = await http().post(`/api/v1/users/${user.id}/setup-code`).set(auth(adminToken));
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      code: '12345678',
      expiresAt: '2026-12-05T09:00:00.000Z',
      organisation: SLUG,
      employeeNumber: 'D-17',
    });
    expect(calls.at(-1)?.url).toBe(`${ISSUER}/api/auth/oidc/accounts/setup-code`);
    expect(calls.at(-1)?.body.sub).toBe('identity-driver');
    // School's administrator is named for Identity's audit event (review L-10).
    expect(calls.at(-1)?.body.requested_by).toEqual(expect.any(String));
    const audit = await withPlatform(prisma, (tx) =>
      tx.auditLog.findMany({ where: { tenantId: TENANT_ID, action: 'user.setup_code.issue' } }),
    );
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain('12345678');

    // Identity refusing is passed on as a refusal, not a code.
    identityAnswers(409, { error: 'privileged_account' });
    const refused = await http().post(`/api/v1/users/${user.id}/setup-code`).set(auth(adminToken));
    expect(refused.status).toBe(400);
  });

  it('needs a recent sign-in of the administrator to give a setup code (review L-8)', async () => {
    const user = (await driverUser())!;
    const admin = await withPlatform(prisma, (tx) =>
      tx.user.findFirstOrThrow({ where: { tenantId: TENANT_ID, email: ADMIN_EMAIL } }),
    );
    await withPlatform(prisma, (tx) =>
      tx.user.update({
        where: { id: admin.id },
        data: { lastLoginAt: new Date(Date.now() - 60 * 60 * 1000) },
      }),
    );
    identityAnswers(200, { code: '12345678' });
    const stale = await http().post(`/api/v1/users/${user.id}/setup-code`).set(auth(adminToken));
    expect(stale.status).toBe(403);
    expect(stale.body.message).toContain('Sign in again');
    await withPlatform(prisma, (tx) =>
      tx.user.update({ where: { id: admin.id }, data: { lastLoginAt: admin.lastLoginAt } }),
    );
  });

  it('refuses giving the driver role a permission that runs the school (review L-9)', async () => {
    const role = await http()
      .patch(`/api/v1/roles/${driverRoleId}`)
      .set(auth(adminToken))
      .send({ permissions: ['bus:drive', 'finance:approve'] });
    expect(role.status).toBe(400);
    const kept = await withPlatform(prisma, (tx) =>
      tx.rolePermission.count({
        where: { roleId: driverRoleId, permission: { key: 'finance:approve' } },
      }),
    );
    expect(kept).toBe(0);
  });

  it('keeps the account away from school roles, an email and a School password', async () => {
    const user = (await driverUser())!;
    const roles = await http()
      .put(`/api/v1/users/${user.id}/roles`)
      .set(auth(adminToken))
      .send({ roleIds: [driverRoleId, adminRoleId] });
    expect(roles.status).toBe(400);
    const email = await http()
      .patch(`/api/v1/users/${user.id}`)
      .set(auth(adminToken))
      .send({ email: 'someone@no-email.example' });
    expect(email.status).toBe(400);
    const reset = await http()
      .post(`/api/v1/users/${user.id}/reset-password`)
      .set(auth(adminToken));
    expect(reset.status).toBe(400);
    const invitation = await http()
      .post(`/api/v1/users/${user.id}/munaxa-invitation`)
      .set(auth(adminToken));
    expect(invitation.status).toBe(400);
    const after = await driverUser();
    expect(after?.email).toBeNull();
    expect(after?.passwordHash).toBeNull();
  });

  it('signs the driver in with Munaxa by subject, with no email in the token', async () => {
    const signedIn = await signInWithMunaxa('identity-driver');
    expect(signedIn.status).toBe(200);
    expect(signedIn.text).toContain('url=/"');
    expect((await driverUser())?.status).toBe('ACTIVE');

    // A token with no email and a subject School does not know signs nobody in.
    const stranger = await signInWithMunaxa('identity-stranger');
    expect(stranger.text).not.toContain('url=/"');
  });
});
