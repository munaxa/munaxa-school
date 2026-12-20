import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IdentitySignInService } from '../auth/identity-sign-in/identity-sign-in.service';
import { PrismaService } from '../prisma/prisma.service';
import { withPlatform, type TxClient } from '../prisma/tenant.helpers';

/**
 * Deletes a cancelled cloud school's data once Munaxa Control says its time is up (20 Dec 2026).
 *
 * Munaxa's terms keep a cancelled customer's data export-only for 90 days; Control emails them 30
 * and 7 days before, and once the date passes lists the deletion for this deployment. Every 30
 * seconds this asks Control, with the deployment's existing credential, and for each school:
 *
 *   0. asks Identity to remove the school's sign-in organisation, through the deployment's client
 *      that made it: erased when School made it, only let go of when the customer's organisation is
 *      shared with other products (School then still deletes its own data);
 *   1. erases its files: every stored version of every object under `tenants/<id>/`;
 *   2. deletes the school in one transaction: first the rows of every table that holds the
 *      school's id without a cascading reference to it (the audit trail, password reset records,
 *      billing transfers...), children before parents, then the school itself, which takes every
 *      other table's rows with it (`ON DELETE CASCADE`);
 *   3. erases its files once more (anything uploaded meanwhile) and tells Control.
 *
 * Before any of it, the school is suspended and its sign-ins ended (review L-5): nobody signs in to
 * it, or keeps a session, while it is being deleted. Only a school Control's New school made (it
 * carries its Identity organisation) is deleted; any other is refused (L-2). When the school's
 * group (Organization) has no school left, the group goes too (I-4).
 *
 * Every step is safe to repeat: a school already gone counts as deleted. A passing failure is tried
 * again on every pass and reported to Control once it keeps failing. Only in the deletion task
 * (`dist/deletion.js`, SCHOOL_DELETION=enabled), never the API (review M-2, I-2).
 */

export interface DeletionRequest {
  readonly id: string;
  readonly tenantId: string;
  /** Control's signed deletion, for Identity; absent for a school Control did not set up. */
  readonly approval?: string | undefined;
}
/** What Identity did with the school's sign-in organisation, as Control records it. */
export type OrganisationResult = 'erased' | 'closed' | 'left' | 'gone' | 'none' | 'not-ours';
export type DeletionReport =
  | { readonly outcome: 'done'; readonly organisation?: OrganisationResult }
  | { readonly outcome: 'failed'; readonly reason: string };

/** Erases every stored object (every version) under a prefix; the number erased. */
export type PrefixEraser = (prefix: string) => Promise<number>;

/** A passing failure is reported to Control after this many passes, once. */
export const DELETION_ATTEMPTS = 10;

const TICK_MS = 30_000;
const TIMEOUT_MS = 8_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TENANT_PREFIX = /^tenants\/[0-9a-f-]{36}\/$/i;

export const isDeletionRequest = (value: unknown): value is DeletionRequest => {
  const v = value as Partial<DeletionRequest> | null;
  return (
    typeof v?.id === 'string' &&
    UUID.test(v.id) &&
    typeof v.tenantId === 'string' &&
    UUID.test(v.tenantId) &&
    (v.approval === undefined || (typeof v.approval === 'string' && v.approval.length <= 4_096))
  );
};

type Outcome = DeletionReport | 'later';
type SignIn = Outcome | { readonly organisation: OrganisationResult };

/**
 * Every table with a `tenantId` column that the school's own deletion does not reach by itself:
 * no foreign key from that column to "Tenant" with ON DELETE CASCADE.
 */
const UNCASCADED = `
  select c.oid::regclass::text as rel, c.oid::int8 as oid
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenantId' and not a.attisdropped
   where n.nspname = current_schema()
     and c.relkind in ('r', 'p')
     and not c.relispartition
     and c.relname <> 'Tenant'
     and not exists (
       select 1 from pg_constraint k
        where k.conrelid = c.oid
          and k.contype = 'f'
          and k.confrelid = '"Tenant"'::regclass
          and k.confdeltype = 'c'
          and k.conkey = array[a.attnum]
     )`;

/** Which of `tables` another of them still refers to: those wait for their children. */
const REFERENCED = `
  select distinct k.confrelid::int8 as oid
    from pg_constraint k
   where k.contype = 'f'
     and k.confrelid::int8 = any($1::int8[])
     and k.conrelid::int8 = any($1::int8[])
     and k.conrelid <> k.confrelid`;

interface Table {
  readonly rel: string;
  readonly oid: bigint | number;
}

const isForeignKeyViolation = (error: unknown): boolean => {
  const meta = (error as { meta?: { code?: unknown } } | null)?.meta;
  const message = error instanceof Error ? error.message : '';
  return meta?.code === '23503' || message.includes('23503') || message.includes('foreign key');
};

/** Deletes one table's rows of the school inside a savepoint; `null` when a reference holds it. */
const deleteRows = async (tx: TxClient, table: Table, tenantId: string): Promise<number | null> => {
  await tx.$executeRawUnsafe('savepoint school_purge');
  try {
    // The name comes from the catalogue, quoted by regclass; the id is a bound parameter.
    const rows = await tx.$executeRawUnsafe(
      `delete from ${table.rel} where "tenantId" = $1::uuid`,
      tenantId,
    );
    await tx.$executeRawUnsafe('release savepoint school_purge');
    return rows;
  } catch (error) {
    if (!isForeignKeyViolation(error)) throw error;
    await tx.$executeRawUnsafe('rollback to savepoint school_purge');
    return null;
  }
};

/**
 * Deletes one school's rows: the tables the cascade does not reach, children first, then the
 * school, which takes the rest. Tables whose rows another table still refers to are tried again
 * after the school (and its cascade) is gone. The number of rows deleted outside the cascade.
 */
export const purgeSchool = async (tx: TxClient, tenantId: string): Promise<number> => {
  const group = (
    await tx.$queryRawUnsafe<{ organizationId: string | null }[]>(
      `select "organizationId" from "Tenant" where id = $1::uuid`,
      tenantId,
    )
  )[0]?.organizationId;
  let left = await tx.$queryRawUnsafe<Table[]>(UNCASCADED);
  let total = 0;
  let schoolGone = false;
  const deleteSchool = async (): Promise<void> => {
    total += await tx.$executeRawUnsafe(`delete from "Tenant" where id = $1::uuid`, tenantId);
    schoolGone = true;
  };
  while (left.length > 0) {
    const referenced = new Set(
      (
        await tx.$queryRawUnsafe<{ oid: bigint | number }[]>(
          REFERENCED,
          left.map((table) => BigInt(table.oid)),
        )
      ).map((row) => String(row.oid)),
    );
    const ordered = [
      ...left.filter((table) => !referenced.has(String(table.oid))),
      ...left.filter((table) => referenced.has(String(table.oid))),
    ];
    const done = new Set<string>();
    for (const table of ordered) {
      const rows = await deleteRows(tx, table, tenantId);
      if (rows === null) continue;
      total += rows;
      done.add(table.rel);
    }
    left = left.filter((table) => !done.has(table.rel));
    if (done.size > 0) continue;
    if (schoolGone) throw new Error('purge_blocked');
    await deleteSchool();
  }
  if (!schoolGone) await deleteSchool();
  // The school's group, once no school is left in it (review I-4): its name and billing email go.
  if (group !== null && group !== undefined) {
    total += await tx.$executeRawUnsafe(
      `delete from "Organization" o where o.id = $1::uuid
          and not exists (select 1 from "Tenant" t where t."organizationId" = o.id)`,
      group,
    );
  }
  return total;
};

@Injectable()
export class DeletionWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DeletionWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private readonly enabled: boolean;
  private readonly control: { url: string; token: string };
  private readonly storage: { bucket?: string; region: string; endpoint?: string };
  private readonly tries = new Map<string, number>();
  private readonly reported = new Set<string>();
  /** What Identity answered, kept until the school's deletion is reported. */
  private readonly organisations = new Map<string, OrganisationResult>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly identity: IdentitySignInService,
    config: ConfigService,
  ) {
    this.enabled =
      config.get<string>('SCHOOL_DELETION') === 'enabled' &&
      config.get<string>('LICENSING_MODE') === 'CONTROL_PLANE';
    this.control = {
      url: (config.get<string>('CONTROL_PLANE_URL') ?? '').replace(/\/+$/, ''),
      token: config.get<string>('CONTROL_PLANE_TOKEN') ?? '',
    };
    this.storage = {
      bucket: config.get<string>('AWS_S3_BUCKET') || undefined,
      region: config.get<string>('AWS_REGION') ?? 'eu-central-1',
      endpoint: config.get<string>('AWS_S3_ENDPOINT') || undefined,
    };
  }

  /** Replaced in tests: erases every version of every object under a school's prefix. */
  eraser: PrefixEraser = (prefix) => this.eraseFromBucket(prefix);

  onModuleInit(): void {
    if (!this.enabled) return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** One pass. Public so tests can drive it. Never throws. */
  async tick(): Promise<number> {
    if (!this.enabled || this.running) return 0;
    this.running = true;
    try {
      let reports = 0;
      for (const request of await this.pending()) {
        const outcome = await this.carryOut(request);
        if (outcome === 'later') continue;
        if (await this.send(request.id, outcome)) reports += 1;
      }
      return reports;
    } catch (error) {
      this.logger.warn(`School data deletion pass failed: ${(error as Error).name}`);
      return 0;
    } finally {
      this.running = false;
    }
  }

  async carryOut(request: DeletionRequest): Promise<Outcome> {
    const prefix = `tenants/${request.tenantId}/`;
    try {
      // While the school's row still names its organisation.
      const signIn = await this.closeOrganisation(request);
      if (signIn === 'later' || 'outcome' in signIn) return signIn;
      this.organisations.set(request.id, signIn.organisation);
      await this.eraser(prefix);
      const rows = await withPlatform(this.prisma, (tx) => purgeSchool(tx, request.tenantId), {
        maxWait: 30_000,
        timeout: 300_000,
      });
      if (rows > 0) this.logger.log(`School ${request.tenantId} deleted`);
      await this.eraser(prefix);
      const organisation = this.organisations.get(request.id) ?? signIn.organisation;
      this.forget(request.id);
      return { outcome: 'done', organisation };
    } catch (error) {
      if ((error as Error).message === 'purge_blocked') {
        return this.refuse(request.id, 'PURGE_BLOCKED');
      }
      this.logger.warn(`School data deletion step failed: ${(error as Error).name}`);
      return this.again(request.id, 'DELETION_UNAVAILABLE');
    }
  }

  /**
   * Suspends the school and ends its sign-ins, then Identity's part: what Identity did, `gone` for a
   * school already deleted, `not-ours` for an organisation another client serves (the school's data
   * still goes), `none` without Control's signed deletion. A school Control's New school did not
   * make (no Identity organisation) is refused before anything changes (review L-2).
   */
  private async closeOrganisation(request: DeletionRequest): Promise<SignIn> {
    const school = await withPlatform(this.prisma, async (tx) => {
      const found = await tx.tenant.findUnique({
        where: { id: request.tenantId },
        select: { identityOrganisation: true, status: true },
      });
      if (found === null || found.identityOrganisation === null) return found;
      // Nobody signs in to it, or keeps a session, while it is being deleted (review L-5).
      if (found.status !== 'SUSPENDED') {
        await tx.tenant.update({ where: { id: request.tenantId }, data: { status: 'SUSPENDED' } });
      }
      await tx.refreshToken.deleteMany({ where: { tenantId: request.tenantId } });
      return found;
    });
    if (school === null) return { organisation: this.organisations.get(request.id) ?? 'gone' };
    const key = school.identityOrganisation;
    if (key === null) return this.refuse(request.id, 'NOT_A_CLOUD_SCHOOL');
    if (request.approval === undefined) {
      this.logger.warn(`School ${request.tenantId}: no signed deletion, organisation left`);
      return { organisation: 'none' };
    }
    const answer = await this.identity.closeOrganisation(key, request.id, request.approval);
    if (typeof answer === 'object') return answer;
    if (answer === 'not-ours') return { organisation: 'not-ours' };
    // An approval refused (one that ran out between passes) is fetched afresh on the next pass.
    if (answer === 'approval-refused') return this.again(request.id, 'IDENTITY_APPROVAL_REFUSED');
    if (answer === 'refused') return this.refuse(request.id, 'IDENTITY_REFUSED');
    return this.again(request.id, 'IDENTITY_UNAVAILABLE');
  }

  /** Every version and delete marker under the prefix, page by page; nothing without a bucket. */
  private async eraseFromBucket(prefix: string): Promise<number> {
    if (!TENANT_PREFIX.test(prefix)) throw new Error('Not a school prefix');
    if (this.storage.bucket === undefined) return 0;
    const { S3Client, ListObjectVersionsCommand, DeleteObjectsCommand } =
      await import('@aws-sdk/client-s3');
    const client = new S3Client({ region: this.storage.region, endpoint: this.storage.endpoint });
    const bucket = this.storage.bucket;
    let erased = 0;
    let markers: { KeyMarker?: string; VersionIdMarker?: string } = {};
    for (;;) {
      const page = await client.send(
        new ListObjectVersionsCommand({ Bucket: bucket, Prefix: prefix, ...markers }),
      );
      const objects = [...(page.Versions ?? []), ...(page.DeleteMarkers ?? [])].flatMap((entry) =>
        entry.Key?.startsWith(prefix) === true
          ? [{ Key: entry.Key, VersionId: entry.VersionId }]
          : [],
      );
      for (let start = 0; start < objects.length; start += 1_000) {
        const answer = await client.send(
          new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: { Objects: objects.slice(start, start + 1_000), Quiet: true },
          }),
        );
        if ((answer.Errors?.length ?? 0) > 0) throw new Error('Some objects were not erased');
      }
      erased += objects.length;
      if (page.IsTruncated !== true || page.NextKeyMarker === undefined) return erased;
      markers = { KeyMarker: page.NextKeyMarker, VersionIdMarker: page.NextVersionIdMarker };
    }
  }

  private refuse(id: string, reason: string): Outcome {
    if (this.reported.has(id)) return 'later';
    this.reported.add(id);
    return { outcome: 'failed', reason };
  }

  private again(id: string, reason: string): Outcome {
    const tries = (this.tries.get(id) ?? 0) + 1;
    this.tries.set(id, tries);
    if (tries < DELETION_ATTEMPTS || this.reported.has(id)) return 'later';
    this.reported.add(id);
    return { outcome: 'failed', reason };
  }

  private forget(id: string): void {
    this.tries.delete(id);
    this.reported.delete(id);
    this.organisations.delete(id);
  }

  private async pending(): Promise<DeletionRequest[]> {
    const response = await fetch(`${this.control.url}/api/v1/products/school/deletions`, {
      headers: { authorization: `Bearer ${this.control.token}`, accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      this.logger.warn(`Control refused the deletion list: ${response.status}`);
      return [];
    }
    const body = (await response.json()) as { items?: unknown };
    return Array.isArray(body.items) ? body.items.filter(isDeletionRequest) : [];
  }

  private async send(id: string, report: DeletionReport): Promise<boolean> {
    try {
      const response = await fetch(
        `${this.control.url}/api/v1/products/school/deletions/${encodeURIComponent(id)}`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${this.control.token}`,
            'content-type': 'application/json',
            accept: 'application/json',
          },
          body: JSON.stringify(report),
          redirect: 'error',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
      if (response.ok) {
        this.logger.log(
          `School data deletion ${report.outcome}${report.outcome === 'failed' ? ` ${report.reason}` : ''}`,
        );
      }
      return response.ok;
    } catch {
      return false;
    }
  }
}
