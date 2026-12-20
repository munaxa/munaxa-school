/**
 * Deleting a cancelled school's data when Munaxa Control says its 90 days are up (20 Dec 2026),
 * against a real PostgreSQL as the restricted application role. Control is stubbed at the network.
 * The school's rows go from every table, the audit trail and other rows the cascade does not reach
 * included; every other school is untouched; a repeat finds nothing and still reports done.
 */
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../src/prisma/prisma.service';
import { withPlatform } from '../src/prisma/tenant.helpers';
import { provisionSchool } from '../src/ops/provision-school';
import { DeletionWorker } from '../src/onboarding/deletion.worker';
import type { IdentitySignInService } from '../src/auth/identity-sign-in/identity-sign-in.service';

const CONTROL = 'https://control.test.munaxa.com';
const run = Math.random().toString(36).slice(2, 8);
const REQUEST_ID = '0b9c3f9e-4a1d-4c1e-9a55-0000000000d1';
const APPROVAL = 'head.body.signature';
type Answer = Awaited<ReturnType<IdentitySignInService['closeOrganisation']>>;

describe('Deleting a cancelled school (e2e)', () => {
  const prisma = new PrismaService();
  const config = new ConfigService({
    LICENSING_MODE: 'CONTROL_PLANE',
    CONTROL_PLANE_URL: CONTROL,
    CONTROL_PLANE_TOKEN: 'mxc_test_token',
    SCHOOL_DELETION: 'enabled',
  });
  const closes: [string, string, string][] = [];
  let identityAnswer: Answer = { organisation: 'erased' };
  const identity = {
    closeOrganisation: (key: string, deletion: string, approval: string) => {
      closes.push([key, deletion, approval]);
      return Promise.resolve(identityAnswer);
    },
  } as unknown as IdentitySignInService;
  const worker = new DeletionWorker(prisma, identity, config);
  const erased: string[] = [];
  worker.eraser = (prefix) => {
    erased.push(prefix);
    return Promise.resolve(0);
  };
  const realFetch = global.fetch;
  let reports: { url: string; body: unknown }[] = [];
  let items: unknown[] = [];

  const make = async (suffix: string): Promise<string> => {
    const slug = `deleted-${suffix}-${run}`;
    await provisionSchool(
      prisma,
      { slug, name: `School ${suffix}`, adminEmail: `principal-${suffix}-${run}@school.example` },
      true,
    );
    return withPlatform(prisma, async (tx) => {
      const tenant = await tx.tenant.findUniqueOrThrow({ where: { slug }, select: { id: true } });
      // Rows the school's own deletion does not cascade to.
      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          actorUserId: null,
          action: 'test.event',
          entityType: 'Tenant',
          entityId: tenant.id,
          metadata: {},
        },
      });
      await tx.passwordResetAudit.create({
        data: {
          tenantId: tenant.id,
          email: `principal-${suffix}-${run}@school.example`,
          action: 'reset.request',
        },
      });
      return tenant.id;
    });
  };

  /** Every row, in every table with a tenantId column, that belongs to the school. */
  const rowsOf = (tenantId: string) =>
    withPlatform(prisma, async (tx) => {
      const tables = await tx.$queryRawUnsafe<{ table_name: string }[]>(
        `select table_name from information_schema.columns
          where column_name = 'tenantId' and table_schema = current_schema()`,
      );
      let total = 0;
      for (const { table_name } of tables) {
        const [row] = await tx.$queryRawUnsafe<{ n: bigint }[]>(
          `select count(*) as n from "${table_name}" where "tenantId" = $1::uuid`,
          tenantId,
        );
        total += Number(row?.n ?? 0);
      }
      const tenant = await tx.tenant.count({ where: { id: tenantId } });
      return total + tenant;
    });

  beforeAll(async () => {
    await prisma.$connect();
  });
  afterAll(async () => {
    global.fetch = realFetch;
    await prisma.$disconnect();
  });
  beforeEach(() => {
    reports = [];
    closes.length = 0;
    identityAnswer = { organisation: 'erased' };
    global.fetch = jest.fn((input: string, init?: RequestInit) => {
      const url = String(input);
      if ((init?.method ?? 'GET') === 'GET') {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ items }) });
      }
      reports.push({ url, body: JSON.parse(init?.body as string) as unknown });
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
    }) as unknown as typeof fetch;
  });

  it('deletes every row of the school, and nothing of another school', async () => {
    const gone = await make('gone');
    const kept = await make('kept');
    expect(await rowsOf(gone)).toBeGreaterThan(3);
    const keptBefore = await rowsOf(kept);
    items = [
      { id: REQUEST_ID, tenantId: gone, approval: APPROVAL },
      { id: 'not-a-uuid', tenantId: gone },
    ];

    await withPlatform(prisma, (tx) =>
      tx.tenant.update({ where: { id: gone }, data: { identityOrganisation: `org-gone-${run}` } }),
    );

    expect(await worker.tick()).toBe(1);

    expect(closes).toEqual([[`org-gone-${run}`, REQUEST_ID, APPROVAL]]);
    expect(await rowsOf(gone)).toBe(0);
    expect(await rowsOf(kept)).toBe(keptBefore);
    expect(erased).toEqual([`tenants/${gone}/`, `tenants/${gone}/`]);
    expect(reports).toEqual([
      {
        url: `${CONTROL}/api/v1/products/school/deletions/${REQUEST_ID}`,
        body: { outcome: 'done', organisation: 'erased' },
      },
    ]);
  });

  it('never deletes a school Control did not make, and changes nothing of it (review L-2)', async () => {
    const own = await make('own');
    const before = await rowsOf(own);
    expect(await worker.carryOut({ id: REQUEST_ID, tenantId: own, approval: APPROVAL })).toEqual({
      outcome: 'failed',
      reason: 'NOT_A_CLOUD_SCHOOL',
    });
    expect(closes).toEqual([]);
    expect(await rowsOf(own)).toBe(before);
    const status = await withPlatform(prisma, (tx) =>
      tx.tenant.findUniqueOrThrow({ where: { id: own }, select: { status: true } }),
    );
    expect(status.status).toBe('ACTIVE');
  });

  it("removes the school's group once its last school is gone (review I-4)", async () => {
    const last = await make('last');
    const group = await withPlatform(prisma, async (tx) => {
      const organization = await tx.organization.create({
        data: { name: `Group ${run}`, slug: `group-${run}`, billingEmail: `bill-${run}@x.test` },
      });
      await tx.tenant.update({
        where: { id: last },
        data: { organizationId: organization.id, identityOrganisation: `org-last-${run}` },
      });
      return organization.id;
    });
    expect(await worker.carryOut({ id: REQUEST_ID, tenantId: last, approval: APPROVAL })).toEqual({
      outcome: 'done',
      organisation: 'erased',
    });
    expect(
      await withPlatform(prisma, (tx) => tx.organization.count({ where: { id: group } })),
    ).toBe(0);
  });

  it("asks nothing of Identity without Control's signed deletion, and says so", async () => {
    const unsigned = await make('unsigned');
    await withPlatform(prisma, (tx) =>
      tx.tenant.update({
        where: { id: unsigned },
        data: { identityOrganisation: `org-unsigned-${run}` },
      }),
    );
    expect(await worker.carryOut({ id: REQUEST_ID, tenantId: unsigned })).toEqual({
      outcome: 'done',
      organisation: 'none',
    });
    expect(closes).toEqual([]);
    expect(await rowsOf(unsigned)).toBe(0);
  });

  it("keeps every row while Identity cannot remove the school's organisation", async () => {
    const waiting = await make('waiting');
    await withPlatform(prisma, (tx) =>
      tx.tenant.update({
        where: { id: waiting },
        data: { identityOrganisation: `org-waiting-${run}` },
      }),
    );
    const before = await rowsOf(waiting);
    identityAnswer = 'unavailable';
    expect(await worker.carryOut({ id: REQUEST_ID, tenantId: waiting, approval: APPROVAL })).toBe(
      'later',
    );
    // Suspended at once: nobody signs in to it while it waits to be deleted (review L-5).
    const status = await withPlatform(prisma, (tx) =>
      tx.tenant.findUniqueOrThrow({ where: { id: waiting }, select: { status: true } }),
    );
    expect(status.status).toBe('SUSPENDED');
    identityAnswer = 'refused';
    const refused = await worker.carryOut({
      id: '0b9c3f9e-4a1d-4c1e-9a55-0000000000d2',
      tenantId: waiting,
      approval: APPROVAL,
    });
    expect(refused).toEqual({ outcome: 'failed', reason: 'IDENTITY_REFUSED' });
    expect(await rowsOf(waiting)).toBe(before);

    // Another product's organisation: not School's to remove, and the school's data still goes.
    identityAnswer = 'not-ours';
    expect(
      await worker.carryOut({ id: REQUEST_ID, tenantId: waiting, approval: APPROVAL }),
    ).toEqual({ outcome: 'done', organisation: 'not-ours' });
    expect(await rowsOf(waiting)).toBe(0);
  });

  it('reports a school already gone as done', async () => {
    const outcome = await worker.carryOut({
      id: REQUEST_ID,
      tenantId: '00000000-0000-4000-8000-0000000000aa',
    });
    expect(outcome).toEqual({ outcome: 'done', organisation: 'gone' });
  });
});
