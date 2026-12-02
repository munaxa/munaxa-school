import { BadRequestException } from '@nestjs/common';
import { isPlatformRole, Permission } from '@school/domain';
import type { TxClient } from '../prisma/tenant.helpers';

/**
 * Staff with no email (owner request, 2 Dec 2026; Identity ADR-0015): a driver or an office helper
 * signs in to Munaxa with the school's organisation, their employee number and a password they
 * chose with a one-time setup code from their administrator.
 *
 * Such an account can be taken over by whoever hands out setup codes, so it never holds a role
 * that runs the school, its money or its people: those keep an email and their own reset.
 */
const RUNS_THE_SCHOOL: ReadonlySet<string> = new Set([
  'SchoolAdmin',
  'Principal',
  'VicePrincipal',
  'FinanceOfficer',
  'Accountant',
  'HR',
]);

/**
 * Permissions that run the school, its money or its people: a role (custom ones included) holding
 * any of them counts as administration too (security review L-9).
 */
const ADMINISTERS: ReadonlySet<string> = new Set<string>([
  Permission.TENANT_MANAGE,
  Permission.SCHOOL_MANAGE,
  Permission.USER_MANAGE,
  Permission.ROLE_MANAGE,
  Permission.FINANCE_MANAGE,
  Permission.FINANCE_APPROVE,
  Permission.FINANCE_EXPORT,
  Permission.FINANCE_TRANSFER_BILLING,
  Permission.FEE_OVERRIDE,
  Permission.TRANSACTION_CREATE,
  Permission.PAYROLL_PREPARE,
  Permission.HR_SENSITIVE_READ,
  Permission.HR_LIFECYCLE_MANAGE,
  Permission.HR_ORG_MANAGE,
  Permission.HR_CONTRACT_MANAGE,
  Permission.HR_DOCUMENT_MANAGE,
]);

/** Whether any of these roles (by key, in this school) must not be held without an email. */
export const privilegedWithoutEmail = async (
  tx: TxClient,
  tenantId: string,
  roleKeys: readonly string[],
): Promise<boolean> => {
  if (roleKeys.some((key) => isPlatformRole(key) || RUNS_THE_SCHOOL.has(key))) return true;
  if (roleKeys.length === 0) return false;
  const granting = await tx.role.count({
    where: {
      OR: [{ tenantId }, { tenantId: null }],
      key: { in: [...roleKeys] },
      rolePermissions: { some: { permission: { key: { in: [...ADMINISTERS] } } } },
    },
  });
  return granting > 0;
};

export const PRIVILEGED_WITHOUT_EMAIL =
  'Staff without an email cannot have an administration, finance or HR role';

/** Refuse roles an account with no email must not hold. */
export const assertRolesWithoutEmail = async (
  tx: TxClient,
  tenantId: string,
  roleKeys: readonly string[],
): Promise<void> => {
  if (await privilegedWithoutEmail(tx, tenantId, roleKeys)) {
    throw new BadRequestException(PRIVILEGED_WITHOUT_EMAIL);
  }
};

/** An employee number as Identity takes it (Identity ADR-0015). */
export const EMPLOYEE_NUMBER = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/;
