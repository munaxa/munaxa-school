/**
 * Adding a school (src/ops/provision-school.ts) against a real, migrated database: a dry run writes
 * nothing, an applied run creates the school, its roles and a Munaxa-only administrator, and a
 * second run changes nothing.
 */
import { generateKeyPairSync } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { inviteAdministrator, provisionSchool, readInput } from '../src/ops/provision-school';
import { withPlatform } from '../src/prisma/tenant.helpers';

const prisma = new PrismaClient();
const SLUG = 'provision-e2e';
const input = readInput({
  SCHOOL_SLUG: SLUG,
  SCHOOL_NAME: 'Provision E2E School',
  ADMIN_EMAIL: 'Principal@Provision-E2E.example ',
});

async function cleanUp(): Promise<void> {
  await withPlatform(prisma, async (tx) => {
    await tx.tenant.deleteMany({ where: { slug: SLUG } });
  });
}

describe('provision-school', () => {
  beforeAll(cleanUp);
  afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  it('refuses input it cannot use', () => {
    expect(() => readInput({ SCHOOL_SLUG: 'Bad Slug', SCHOOL_NAME: '', ADMIN_EMAIL: 'x' })).toThrow(
      /SCHOOL_SLUG[\s\S]*SCHOOL_NAME[\s\S]*ADMIN_EMAIL/,
    );
    expect(input.adminEmail).toBe('principal@provision-e2e.example');
  });

  it('writes nothing on a dry run', async () => {
    const plan = await provisionSchool(prisma, input, false);
    expect(plan[0]).toMatch(/create school "provision-e2e"/);
    expect(plan.at(-1)).toMatch(/create administrator principal@provision-e2e\.example/);
    const tenant = await withPlatform(prisma, (tx) =>
      tx.tenant.findUnique({ where: { slug: SLUG } }),
    );
    expect(tenant).toBeNull();
  });

  it('creates the school, its roles and an administrator without a password', async () => {
    await provisionSchool(prisma, input, true);
    const tenant = await withPlatform(prisma, (tx) =>
      tx.tenant.findUniqueOrThrow({ where: { slug: SLUG } }),
    );
    expect(tenant.status).toBe('ACTIVE');
    const adminPermissions = await withPlatform(prisma, (tx) =>
      tx.rolePermission.count({ where: { role: { tenantId: tenant.id, key: 'SchoolAdmin' } } }),
    );
    expect(adminPermissions).toBeGreaterThan(0);
    const users = await withPlatform(prisma, (tx) =>
      tx.user.findMany({
        where: { tenantId: tenant.id },
        select: {
          email: true,
          status: true,
          passwordHash: true,
          mustChangePassword: true,
          userRoles: { select: { role: { select: { key: true } } } },
        },
      }),
    );
    // One school record and its main campus, so setup starts at a usable page (H-5, M-6).
    const campuses = await withPlatform(prisma, (tx) =>
      tx.campus.findMany({
        where: { tenantId: tenant.id },
        select: { isMain: true, school: { select: { nameEn: true } } },
      }),
    );
    expect(campuses).toEqual([{ isMain: true, school: { nameEn: input.name } }]);
    expect(users).toEqual([
      {
        email: 'principal@provision-e2e.example',
        status: 'ACTIVE',
        passwordHash: null,
        mustChangePassword: false,
        userRoles: [{ role: { key: 'SchoolAdmin' } }],
      },
    ]);
  });

  it('changes nothing when run again', async () => {
    const again = await provisionSchool(prisma, input, true);
    expect(again).toEqual([
      'school "provision-e2e" exists (ACTIVE), left as it is',
      'administrator principal@provision-e2e.example exists, left as it is',
    ]);
  });

  it("forgets the administrator's previous Munaxa account only when asked (ADMIN_RECONNECT)", async () => {
    const tenant = await withPlatform(prisma, (tx) =>
      tx.tenant.findUniqueOrThrow({ where: { slug: SLUG } }),
    );
    await withPlatform(prisma, (tx) =>
      tx.user.updateMany({
        where: { tenantId: tenant.id, email: input.adminEmail },
        data: { identitySubject: 'old-organisation-subject' },
      }),
    );
    const plain = await provisionSchool(prisma, input, true);
    expect(plain.at(-1)).toMatch(/exists, left as it is/);

    const reconnect = { ...input, reconnectAdmin: true };
    const dry = await provisionSchool(prisma, reconnect, false);
    expect(dry.at(-1)).toMatch(/forget its previous Munaxa account/);
    const stillLinked = await withPlatform(prisma, (tx) =>
      tx.user.findFirstOrThrow({ where: { tenantId: tenant.id, email: input.adminEmail } }),
    );
    expect(stillLinked.identitySubject).toBe('old-organisation-subject');

    await provisionSchool(prisma, reconnect, true);
    const admin = await withPlatform(prisma, (tx) =>
      tx.user.findFirstOrThrow({ where: { tenantId: tenant.id, email: input.adminEmail } }),
    );
    expect(admin.identitySubject).toBeNull();
    expect(admin.status).toBe('ACTIVE');
    const audit = await withPlatform(prisma, (tx) =>
      tx.auditLog.count({ where: { tenantId: tenant.id, action: 'auth.identity.unlinked' } }),
    );
    expect(audit).toBe(1);
  });

  it("invites the administrator through Identity with the school's client (INVITE_ADMIN)", async () => {
    const env = {
      IDENTITY_SIGN_IN: 'enabled',
      IDENTITY_ISSUER: 'https://id.test.munaxa.com',
      IDENTITY_SIGN_IN_CLIENTS: `${SLUG}|school-${SLUG}|test-school`,
      IDENTITY_SIGN_IN_CLIENT_SECRETS: `school-${SLUG}=${'s'.repeat(43)}`,
      IDENTITY_PUBLIC_KEYS: JSON.stringify([
        {
          kid: 'k1',
          publicKey: generateKeyPairSync('ec', { namedCurve: 'P-256' })
            .publicKey.export({ type: 'spki', format: 'pem' })
            .toString(),
        },
      ]),
    };
    const calls: { url: string; authorization: string; body: string }[] = [];
    const realFetch = global.fetch;
    global.fetch = jest.fn((url: string | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({
        url: String(url),
        authorization: headers.authorization ?? '',
        body: typeof init?.body === 'string' ? init.body : '',
      });
      return Promise.resolve({
        ok: true,
        status: 201,
        json: () => Promise.resolve({ result: 'invited', sub: 's' }),
      } as Response);
    }) as typeof fetch;
    try {
      const invited = { ...input, inviteAdmin: true };
      expect(await inviteAdministrator(invited, false, env)).toBe(
        'invite the administrator to Munaxa',
      );
      expect(calls).toHaveLength(0);
      expect(await inviteAdministrator(invited, true, env)).toBe(
        'Munaxa invitation for the administrator: invited',
      );
      expect(calls).toEqual([
        {
          url: 'https://id.test.munaxa.com/api/auth/oidc/accounts',
          authorization: `Basic ${Buffer.from(`school-${SLUG}:${'s'.repeat(43)}`).toString('base64')}`,
          body: JSON.stringify({ email: 'principal@provision-e2e.example' }),
        },
      ]);
      expect(await inviteAdministrator(invited, true, {})).toMatch(/does not sign in with Munaxa/);
    } finally {
      global.fetch = realFetch;
    }
  });
});
