import type { TxClient } from '../prisma/tenant.helpers';
import { usesSchoolPassword } from '../auth/services/staff-password-sign-in';

/**
 * Connect a School account to the people records it belongs to, by email, when that is
 * unambiguous: exactly one record with that address, not yet connected to any account.
 *
 * - An account holding the Parent role is connected to the parent record with that `email`.
 * - A staff account (any role other than Parent or Student) is connected to the employee record
 *   with that `personalEmail`, and to the employee's teacher facet when it has one.
 *
 * Students have no email on their record, so they are only ever connected explicitly
 * (`AppAccessRepository.grantStudent`). Returns what was connected, as `kind:id`.
 */
export async function linkUserToRecords(
  tx: TxClient,
  tenantId: string,
  userId: string,
  email: string,
  roleKeys: readonly string[],
): Promise<string[]> {
  const linked: string[] = [];
  const address = { equals: email.trim(), mode: 'insensitive' as const };

  if (roleKeys.includes('Parent')) {
    const parents = await tx.parent.findMany({
      where: { tenantId, deletedAt: null, email: address },
      select: { id: true, userId: true },
      take: 2,
    });
    const [parent] = parents;
    if (parents.length === 1 && parent && parent.userId === null) {
      await tx.parent.update({ where: { id: parent.id }, data: { userId } });
      linked.push(`parent:${parent.id}`);
    }
  }

  if (roleKeys.length > 0 && !usesSchoolPassword(roleKeys)) {
    const employees = await tx.employee.findMany({
      where: { tenantId, deletedAt: null, personalEmail: address },
      select: { id: true, userId: true },
      take: 2,
    });
    const [employee] = employees;
    if (employees.length === 1 && employee && employee.userId === null) {
      await tx.employee.update({ where: { id: employee.id }, data: { userId } });
      linked.push(`employee:${employee.id}`);
      const teacher = await linkTeacherFacet(tx, employee.id, userId);
      if (teacher) linked.push(`teacher:${teacher}`);
    }
  }
  return linked;
}

/** Connect an employee's open teacher facet to the account, when it has none. Returns its id. */
export async function linkTeacherFacet(
  tx: TxClient,
  employeeId: string,
  userId: string,
): Promise<string | null> {
  const teacher = await tx.teacher.findUnique({
    where: { employeeId },
    select: { id: true, userId: true, deletedAt: true },
  });
  if (!teacher || teacher.deletedAt !== null || teacher.userId !== null) return null;
  const taken = await tx.teacher.findFirst({ where: { userId }, select: { id: true } });
  if (taken) return null;
  await tx.teacher.update({ where: { id: teacher.id }, data: { userId } });
  return teacher.id;
}
