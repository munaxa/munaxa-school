/**
 * Munaxa Control's "New school", carried out by this deployment (src/onboarding, walkthrough H-1),
 * against a real PostgreSQL as the restricted application role. Control and Identity are stubbed
 * at the network: the worker lists its requests from Control, asks Identity for the school's own
 * organisation, makes the school and its principal, asks Identity to invite the principal, and
 * reports the tenant. A school code that belongs to another school is never taken over, and every
 * step is safe to repeat.
 */
import { generateKeyPairSync } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../src/prisma/prisma.service';
import { withPlatform } from '../src/prisma/tenant.helpers';
import { IdentitySignInService } from '../src/auth/identity-sign-in/identity-sign-in.service';
import { OnboardingWorker } from '../src/onboarding/onboarding.worker';

const CONTROL = 'https://control.test.munaxa.com';
const ISSUER = 'https://id.test.munaxa.com';
const run = Math.random().toString(36).slice(2, 8);
const SLUG = `new-school-${run}`;
const ORG = `new-org-${run}`;
const EMAIL = `principal-${run}@new-school.example`;
const REQUEST_ID = '0b9c3f9e-4a1d-4c1e-9a55-000000000001';

interface Call {
  readonly url: string;
  readonly method: string;
  readonly body: unknown;
}

describe('New school from Munaxa Control (e2e)', () => {
  const prisma = new PrismaService();
  const config = new ConfigService({
    LICENSING_MODE: 'CONTROL_PLANE',
    CONTROL_PLANE_URL: CONTROL,
    CONTROL_PLANE_TOKEN: 'mxc_test_token',
    SCHOOL_ONBOARDING: 'enabled',
    IDENTITY_SIGN_IN: 'enabled',
    IDENTITY_ISSUER: ISSUER,
    IDENTITY_SIGN_IN_REDIRECT_URI: 'https://school.test.munaxa.com/api/v1/auth/identity/callback',
    IDENTITY_SIGN_IN_DEPLOYMENT_CLIENT: 'school-nonprod',
    IDENTITY_SIGN_IN_CLIENTS: 'legacy-school|school-legacy|legacy-org',
    IDENTITY_SIGN_IN_CLIENT_SECRETS: `school-nonprod=${'s'.repeat(43)},school-legacy=${'l'.repeat(43)}`,
    IDENTITY_PUBLIC_KEYS: JSON.stringify([
      {
        kid: 'k1',
        publicKey: generateKeyPairSync('ec', { namedCurve: 'P-256' })
          .publicKey.export({ type: 'spki', format: 'pem' })
          .toString(),
      },
    ]),
  });
  const identity = new IdentitySignInService(config, prisma);
  const worker = new OnboardingWorker(prisma, identity, config);
  const realFetch = global.fetch;
  let calls: Call[] = [];
  let requests: unknown[] = [];
  let organisationAnswer: { status: number; body: unknown } = {
    status: 201,
    body: { result: 'created', organisation: ORG },
  };

  const json = (status: number, body: unknown) =>
    Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });

  beforeAll(async () => {
    await prisma.$connect();
  });
  afterAll(async () => {
    global.fetch = realFetch;
    await prisma.$disconnect();
  });
  beforeEach(() => {
    calls = [];
    global.fetch = jest.fn((input: string, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
      calls.push({ url, method, body });
      if (url === `${CONTROL}/api/v1/products/school/onboardings`) {
        return json(200, { items: requests });
      }
      if (url.startsWith(`${CONTROL}/api/v1/products/school/onboardings/`)) return json(201, {});
      if (url === `${ISSUER}/api/auth/oidc/organisations`) {
        return json(organisationAnswer.status, organisationAnswer.body);
      }
      if (url === `${ISSUER}/api/auth/oidc/accounts`) {
        return json(201, { result: 'invited', sub: 'identity-sub-1' });
      }
      return json(404, {});
    }) as unknown as typeof fetch;
  });

  const request = (overrides: Record<string, unknown> = {}) => ({
    id: REQUEST_ID,
    tenant: { slug: SLUG, name: 'New School' },
    organisation: ORG,
    administrator: { email: EMAIL, firstName: 'Rana', lastName: 'Haddad' },
    ...overrides,
  });
  const reports = () =>
    calls.filter((c) => c.method === 'POST' && c.url.includes('/products/school/onboardings/'));

  it('makes the school, its organisation and its principal, invites the principal and reports the tenant', async () => {
    requests = [request()];
    expect(await worker.tick()).toBe(1);

    const tenant = await withPlatform(prisma, (tx) =>
      tx.tenant.findUniqueOrThrow({ where: { slug: SLUG } }),
    );
    expect(tenant).toMatchObject({
      status: 'ACTIVE',
      identityOrganisation: ORG,
      name: 'New School',
    });
    const admin = await withPlatform(prisma, (tx) =>
      tx.user.findFirstOrThrow({
        where: { tenantId: tenant.id, email: EMAIL },
        include: { userRoles: { include: { role: true } } },
      }),
    );
    expect(admin.passwordHash).toBeNull();
    expect(admin.userRoles.map((ur) => ur.role.key)).toEqual(['SchoolAdmin']);

    expect(calls.find((c) => c.url.endsWith('/organisations'))?.body).toEqual({
      key: ORG,
      name: 'New School',
    });
    expect(calls.find((c) => c.url.endsWith('/accounts'))?.body).toEqual({
      email: EMAIL,
      organisation: ORG,
    });
    expect(reports().map((c) => c.body)).toEqual([
      { outcome: 'done', tenantId: tenant.id, invitation: 'invited' },
    ]);
    const audit = await withPlatform(prisma, (tx) =>
      tx.auditLog.findMany({ where: { tenantId: tenant.id, action: 'platform.school.onboarded' } }),
    );
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain(EMAIL);

    // Staff of the new school are offered Munaxa sign-in at once, naming its organisation.
    const started = await identity.start(SLUG);
    expect(new URL(started!.url).searchParams.get('organization')).toBe(ORG);
  });

  it('carries out the same request again without changing anything (a retry)', async () => {
    organisationAnswer = { status: 200, body: { result: 'exists', organisation: ORG } };
    requests = [request()];
    expect(await worker.tick()).toBe(1);
    const tenants = await withPlatform(prisma, (tx) =>
      tx.tenant.findMany({ where: { slug: SLUG } }),
    );
    expect(tenants).toHaveLength(1);
    const users = await withPlatform(prisma, (tx) =>
      tx.user.count({ where: { tenantId: tenants[0]!.id } }),
    );
    expect(users).toBe(1);
    expect(reports()[0]?.body).toMatchObject({ outcome: 'done', tenantId: tenants[0]!.id });
  });

  it("never adds a principal to another school, nor gives a school Munaxa's organisation", async () => {
    organisationAnswer = { status: 201, body: { result: 'created', organisation: 'x' } };
    // The same school code, another organisation: somebody else's school.
    requests = [request({ organisation: `other-org-${run}` })];
    await worker.tick();
    expect(reports().map((c) => c.body)).toEqual([
      { outcome: 'failed', reason: 'SCHOOL_CODE_TAKEN' },
    ]);
    // Another school code, this organisation: already another school's.
    calls = [];
    requests = [request({ tenant: { slug: `second-${run}`, name: 'Second' } })];
    await worker.tick();
    expect(reports().map((c) => c.body)).toEqual([
      { outcome: 'failed', reason: 'ORGANISATION_IN_USE' },
    ]);
    // A school code that has its own configured client (its own organisation) is never made here.
    calls = [];
    requests = [request({ tenant: { slug: 'legacy-school', name: 'Legacy' } })];
    await worker.tick();
    expect(reports().map((c) => c.body)).toEqual([
      { outcome: 'failed', reason: 'SCHOOL_CLIENT_CONFIGURED' },
    ]);
    expect(calls.some((c) => c.url.startsWith(ISSUER))).toBe(false);
    // Munaxa's own organisation, or a malformed request, never reaches Identity.
    for (const bad of [
      request({ tenant: { slug: `third-${run}`, name: 'T' }, organisation: 'munaxa-group' }),
      request({ tenant: { slug: 'Bad Slug', name: 'T' } }),
      request({ tenant: { slug: `fourth-${run}`, name: 'T' }, administrator: { email: 'nope' } }),
    ]) {
      calls = [];
      requests = [bad];
      await worker.tick();
      expect(reports().map((c) => c.body)).toEqual([
        { outcome: 'failed', reason: 'INVALID_REQUEST' },
      ]);
      expect(calls.some((c) => c.url.startsWith(ISSUER))).toBe(false);
    }
    const principalCount = await withPlatform(prisma, (tx) =>
      tx.user.count({ where: { email: EMAIL } }),
    );
    expect(principalCount).toBe(1);
  });

  it('reports an organisation Identity will not give, and makes no school for it', async () => {
    organisationAnswer = { status: 409, body: { error: 'organisation_taken' } };
    const slug = `taken-${run}`;
    requests = [request({ tenant: { slug, name: 'Taken' }, organisation: `taken-org-${run}` })];
    await worker.tick();
    expect(reports().map((c) => c.body)).toEqual([
      { outcome: 'failed', reason: 'ORGANISATION_TAKEN' },
    ]);
    expect(
      await withPlatform(prisma, (tx) => tx.tenant.findUnique({ where: { slug } })),
    ).toBeNull();
  });

  it("passes Control's approval to Identity to join the customer's existing organisation (ADR-0011)", async () => {
    organisationAnswer = { status: 200, body: { result: 'exists', organisation: `acme-${run}` } };
    const slug = `acme-school-${run}`;
    requests = [
      request({
        tenant: { slug, name: 'Acme School' },
        organisation: `acme-${run}`,
        approval: 'header.claims.signature',
      }),
    ];
    expect(await worker.tick()).toBe(1);
    expect(calls.find((c) => c.url.endsWith('/organisations'))?.body).toEqual({
      key: `acme-${run}`,
      name: 'Acme School',
      approval: 'header.claims.signature',
    });
    const tenant = await withPlatform(prisma, (tx) =>
      tx.tenant.findUniqueOrThrow({ where: { slug } }),
    );
    expect(tenant.identityOrganisation).toBe(`acme-${run}`);

    // An approval Identity does not accept is reported, and no school is made.
    calls = [];
    organisationAnswer = { status: 403, body: { error: 'approval_refused' } };
    const refused = `refused-${run}`;
    requests = [
      request({
        tenant: { slug: refused, name: 'Refused' },
        organisation: `refused-org-${run}`,
        approval: 'header.claims.forged',
      }),
    ];
    await worker.tick();
    expect(reports().map((c) => c.body)).toEqual([
      { outcome: 'failed', reason: 'APPROVAL_REFUSED' },
    ]);
    expect(
      await withPlatform(prisma, (tx) => tx.tenant.findUnique({ where: { slug: refused } })),
    ).toBeNull();
  });

  it('leaves a request for the next pass while Identity cannot be reached', async () => {
    organisationAnswer = { status: 503, body: {} };
    const slug = `later-${run}`;
    requests = [request({ tenant: { slug, name: 'Later' }, organisation: `later-org-${run}` })];
    expect(await worker.tick()).toBe(0);
    expect(reports()).toEqual([]);
    expect(
      await withPlatform(prisma, (tx) => tx.tenant.findUnique({ where: { slug } })),
    ).toBeNull();
  });
});
