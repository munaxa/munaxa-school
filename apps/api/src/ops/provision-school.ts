/**
 * Add a school and its first administrator. A Munaxa operator runs this once per new school; the
 * school's licence, plan and subscription live in Munaxa Control, not here.
 *
 * The administrator has no School password: staff sign in with Munaxa (docs/security/
 * identity-sign-in.md). Their Identity account must use the same email address, checked in
 * Identity, with two-step verification on.
 *
 *   SCHOOL_SLUG=al-noor SCHOOL_NAME='Al Noor School' ADMIN_EMAIL=principal@al-noor.example \
 *   ADMIN_FIRST_NAME=Rana ADMIN_LAST_NAME=Haddad \
 *   pnpm --filter @school/api school:provision            # dry run: says what it would do
 *   ... APPLY=yes pnpm --filter @school/api school:provision # does it
 *
 * In the API image (a one-off task with the API's database settings): `node dist/ops/provision-school.js`.
 *
 * Two optional steps, for a school that signs in with Munaxa:
 *
 * - `INVITE_ADMIN=yes` asks Munaxa Identity to invite the administrator (an email with a link to
 *   choose their Munaxa password), with the school's own sign-in client, exactly as the Users page
 *   invites staff. Identity creates the account only in the school's own organisation, and reports
 *   an existing account instead of changing it. Needs the API's Identity settings
 *   (IDENTITY_SIGN_IN, IDENTITY_ISSUER, IDENTITY_SIGN_IN_CLIENTS, IDENTITY_SIGN_IN_CLIENT_SECRETS,
 *   IDENTITY_PUBLIC_KEYS).
 * - `ADMIN_RECONNECT=yes` forgets which Munaxa account the existing administrator signed in with,
 *   for a school moved to a new Identity organisation (one organisation per customer): the next
 *   sign-in connects the account from the new organisation, checked by email and two-step
 *   verification like any first sign-in. Nothing else about the administrator changes.
 *
 * Input comes from the environment, never from arguments. Idempotent: running it again changes
 * nothing that already exists, and it never changes an existing user's roles or status.
 * Plain PrismaClient (no Nest DI), like the other scripts here.
 */
import type { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { ALL_PERMISSIONS, SCHOOL_ROLES, permissionsForRole } from '@school/domain';
import { IdentitySignInService } from '../auth/identity-sign-in/identity-sign-in.service';

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ProvisionInput {
  slug: string;
  name: string;
  adminEmail: string;
  adminFirstName?: string;
  adminLastName?: string;
  /**
   * The school's own Munaxa Identity organisation (Munaxa Control's "New school", onboarding/).
   * Set on a new school. An existing school keeps its own; one with another is refused.
   */
  identityOrganisation?: string;
  /** ADMIN_RECONNECT=yes: forget the administrator's previous Munaxa account. */
  reconnectAdmin?: boolean;
  /** INVITE_ADMIN=yes: ask Identity to invite the administrator. */
  inviteAdmin?: boolean;
}

/** The school code is taken by a school that is not this request's (another organisation). */
export class SchoolCodeTakenError extends Error {
  constructor() {
    super('That school code belongs to another school');
    this.name = 'SchoolCodeTakenError';
  }
}

export function readInput(env: NodeJS.ProcessEnv): ProvisionInput {
  const slug = (env['SCHOOL_SLUG'] ?? '').trim().toLowerCase();
  const name = (env['SCHOOL_NAME'] ?? '').trim();
  const adminEmail = (env['ADMIN_EMAIL'] ?? '').trim().toLowerCase();
  const problems: string[] = [];
  if (!SLUG.test(slug)) problems.push('SCHOOL_SLUG: lowercase letters, digits and "-", at most 64');
  if (name.length === 0 || name.length > 200) problems.push('SCHOOL_NAME: 1 to 200 characters');
  if (!EMAIL.test(adminEmail)) problems.push('ADMIN_EMAIL: an email address');
  if (problems.length > 0) throw new Error(problems.join('\n'));
  return {
    slug,
    name,
    adminEmail,
    adminFirstName: env['ADMIN_FIRST_NAME']?.trim() || undefined,
    adminLastName: env['ADMIN_LAST_NAME']?.trim() || undefined,
    reconnectAdmin: env['ADMIN_RECONNECT'] === 'yes',
    inviteAdmin: env['INVITE_ADMIN'] === 'yes',
  };
}

export async function provisionSchool(
  prisma: PrismaClient,
  input: ProvisionInput,
  apply: boolean,
): Promise<string[]> {
  const done: string[] = [];
  await prisma.$transaction(
    async (tx) => {
      // Row-level security: the tenant, its roles and the global catalogue are written across
      // tenants, so this runs in the platform context, as every seed here does.
      await tx.$executeRaw`SELECT set_config('app.is_platform', 'on', true)`;

      for (const key of ALL_PERMISSIONS) {
        const category = key.split(':')[0] ?? 'general';
        if (apply) {
          await tx.permission.upsert({ where: { key }, update: {}, create: { key, category } });
        }
      }

      let tenant = await tx.tenant.findUnique({ where: { slug: input.slug } });
      if (tenant) {
        // A request for a new school never adds an administrator to somebody else's school: an
        // existing one is only carried on when it is the same request's (same organisation).
        if (
          input.identityOrganisation !== undefined &&
          tenant.identityOrganisation !== input.identityOrganisation
        ) {
          throw new SchoolCodeTakenError();
        }
        done.push(`school "${input.slug}" exists (${tenant.status}), left as it is`);
      } else {
        done.push(`create school "${input.slug}" (${input.name}), ACTIVE`);
        if (apply) {
          tenant = await tx.tenant.create({
            data: {
              name: input.name,
              slug: input.slug,
              status: 'ACTIVE',
              ...(input.identityOrganisation === undefined
                ? {}
                : { identityOrganisation: input.identityOrganisation }),
            },
          });
        }
      }
      const tenantId = tenant?.id;

      for (const key of SCHOOL_ROLES) {
        const role = tenantId ? await tx.role.findFirst({ where: { tenantId, key } }) : null;
        if (role) continue;
        done.push(`create role ${key}`);
        if (!apply || !tenantId) continue;
        const created = await tx.role.create({
          data: { tenantId, key, scope: 'SCHOOL', isSystem: true },
        });
        const permissions = await tx.permission.findMany({
          where: { key: { in: permissionsForRole(key) } },
          select: { id: true },
        });
        if (permissions.length > 0) {
          await tx.rolePermission.createMany({
            data: permissions.map((p) => ({ roleId: created.id, permissionId: p.id })),
            skipDuplicates: true,
          });
        }
      }

      // One school and its main campus, so the new school's first pages are usable without
      // first discovering "add a school inside your school" (walkthrough H-5, M-6). Renamed later
      // in School structure.
      const hasSchool = tenantId
        ? (await tx.school.count({ where: { tenantId, deletedAt: null } })) > 0
        : false;
      if (!hasSchool) {
        done.push(`create the school record "${input.name}" with its main campus`);
        if (apply && tenantId) {
          const school = await tx.school.create({
            data: { tenantId, nameEn: input.name, nameAr: input.name },
          });
          await tx.campus.create({
            data: {
              tenantId,
              schoolId: school.id,
              nameEn: 'Main campus',
              nameAr: 'الحرم الرئيسي',
              isMain: true,
            },
          });
        }
      }

      const existing = tenantId
        ? await tx.user.findUnique({
            where: { tenantId_email: { tenantId, email: input.adminEmail } },
          })
        : null;
      if (existing) {
        if (input.reconnectAdmin && existing.identitySubject !== null) {
          done.push(
            'administrator exists: forget its previous Munaxa account, the next sign-in connects ' +
              "the one in the school's organisation",
          );
          if (!apply || !tenantId) return;
          await tx.user.update({ where: { id: existing.id }, data: { identitySubject: null } });
          await tx.auditLog.create({
            data: {
              tenantId,
              action: 'auth.identity.unlinked',
              entityType: 'User',
              entityId: existing.id,
              metadata: { reason: 'school-provision ADMIN_RECONNECT' },
            },
          });
          return;
        }
        done.push(`administrator ${input.adminEmail} exists, left as it is`);
        return;
      }
      done.push(`create administrator ${input.adminEmail} (SchoolAdmin, signs in with Munaxa)`);
      if (!apply || !tenantId) return;
      const admin = await tx.user.create({
        data: {
          tenantId,
          email: input.adminEmail,
          status: 'ACTIVE',
          // No School password: staff sign in with Munaxa only.
          passwordHash: null,
          mustChangePassword: false,
          firstNameEn: input.adminFirstName ?? null,
          lastNameEn: input.adminLastName ?? null,
        },
      });
      const adminRole = await tx.role.findFirstOrThrow({ where: { tenantId, key: 'SchoolAdmin' } });
      await tx.userRole.create({ data: { tenantId, userId: admin.id, roleId: adminRole.id } });
    },
    { maxWait: 60_000, timeout: 60_000 },
  );
  return done;
}

/**
 * Ask Identity to invite the administrator (INVITE_ADMIN=yes), after the school committed. The
 * answer is reported as Identity gave it; the address is never logged by the invitation itself.
 */
export async function inviteAdministrator(
  input: ProvisionInput,
  apply: boolean,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  const identity = new IdentitySignInService({
    get: <T>(key: string) => env[key] as T | undefined,
  } as unknown as ConfigService);
  if (!identity.offers(input.slug, input.identityOrganisation)) {
    return `not invited: school "${input.slug}" does not sign in with Munaxa here (IDENTITY_SIGN_IN_CLIENTS)`;
  }
  if (!apply) return 'invite the administrator to Munaxa';
  const result = await identity.inviteStaff(
    input.slug,
    input.adminEmail,
    input.identityOrganisation,
  );
  return `Munaxa invitation for the administrator: ${result}`;
}

async function main(): Promise<void> {
  const input = readInput(process.env);
  const apply = process.env['APPLY'] === 'yes';
  const prisma = new PrismaClient();
  try {
    const done = await provisionSchool(prisma, input, apply);
    if (input.inviteAdmin) done.push(await inviteAdministrator(input, apply));
    const lines = [
      apply ? 'Done:' : 'Dry run (APPLY=yes to do it):',
      ...done.map((l) => `  - ${l}`),
    ];
    process.stdout.write(`${lines.join('\n')}\n`);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
